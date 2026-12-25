import { showDate } from "@/lib/date-utils";
import { findUnitByName } from "@/lib/unit-lookup";
import { kvStore } from "@/lib/kv-store";
import { request as apiRequest, runSave } from "@/lib/api-client";
import { computePdcTotals } from "@/lib/finance/finance-reconciliation";
import { useState, useEffect, useMemo, useRef } from "react";
import { useSearch } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Receipt,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Landmark,
  ArrowUpRight,
  ArrowDownLeft,
  Loader2,
  RefreshCw,
  Search,
  Filter,
  Download,
  Plus,
  XCircle,
  Banknote,
  Calendar,
  Building,
  Building2,
  Home,
  User,
  ArrowUpDown,
  ArrowRightLeft,
  Check, Scale, FileText,
} from "lucide-react";
import { toast } from "sonner";
import { openPrintable7DayLegalNotice, openPrintableRdcFilingPack } from "@/lib/qatar-legal-engine";
import { db } from "@/lib/db";
import {
  depositPdc,
  clearPdc,
  returnPdc,
  bouncePdc,
  cancelPdc,
  cashDepositInPlaceOfPdc,
  bankTransferInPlaceOfPdc,
  receivePdc,
  type PdcContextHints,
} from "@/lib/finance/pdcService";
import {
  DEFAULT_COMPANY_BANK_ACCOUNTS,
  fetchCompanyBankAccounts,
  saveCompanyBankAccount,
  type CompanyBankAccount,
} from "@/lib/finance/bankAccounts";
import { collectSecurityDeposit } from "@/lib/finance/depositService";
import { useAppData } from "@/lib/app-data-context";
import { useFinanceStore, resolvePdcBankGl } from "@/lib/finance/finance-store";
import {
  GUARANTEE_CHEQUE_DATE,
  SECURITY_DEPOSIT_GUARANTEE_ENTRIES,
  KAHRAMAA_DEPOSIT_ENTRIES,
  resolvePropertyFromUnitCode,
} from "@/lib/finance/kahramaa-deposits-data";
import { ReceiptModal, type TenantReceiptDetails } from "@/components/receipt-modal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";

const PAGE_SIZE = 20;

// ── GL Impact Definition ─────────────────────────────────────────────────────
type GlImpact = {
  type: "Debit" | "Credit";
  account: string;
  code: string;
  description: string;
};

type ActionConfig = {
  action: "deposit" | "clear" | "return" | "cancel";
  title: string;
  description: string;
  icon: React.ReactNode;
  color: string;
  impacts: GlImpact[];
  newStatus: string;
  newSharedStatus: "received" | "deposited" | "cleared" | "bounced" | "returned" | "replaced" | "cancelled";
};

function getActionConfig(action: "deposit" | "clear" | "return" | "cancel", chequeNo: string, tenantName: string, amount: number): ActionConfig {
  const fmtAmt = `QAR ${amount.toLocaleString()}`;
  if (action === "deposit") {
    return {
      action,
      title: "Confirm PDC Bank Deposit",
      description: `You are depositing Cheque #${chequeNo} (${tenantName}) of ${fmtAmt} into the bank account.`,
      icon: <Landmark className="h-5 w-5 text-blue-600" />,
      color: "blue",
      newStatus: "Deposited",
      newSharedStatus: "deposited",
      impacts: [
        { type: "Debit",  account: "Commercial Bank of Qatar (CBQ)", code: "12000001", description: "Cash received into bank (Dr Bank)" },
        { type: "Credit", account: "Rent PDC In Hand",               code: "12900001", description: "PDC deposited to bank (Cr PDC In Hand)" },
        { type: "Debit",  account: "Customer(PDC) - Unit Account", code: "21400001", description: "Customer PDC Liability settled (Dr 21400)" },
        { type: "Credit", account: "Tenant Rent Receivable",       code: "12413001", description: "Tenant dues offset upon bank deposit (Cr 12413)" },
      ],
    };
  }
  if (action === "clear") {
    return {
      action,
      title: "Confirm PDC Bank Clearance",
      description: `You are marking Cheque #${chequeNo} (${tenantName}) of ${fmtAmt} as cleared in bank.`,
      icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
      color: "emerald",
      newStatus: "Cleared",
      newSharedStatus: "cleared",
      impacts: [
        { type: "Debit",  account: "Customer(PDC) - Unit Account", code: "21400", description: "Customer PDC Liability settled" },
        { type: "Credit", account: "Tenant Rent Receivable",       code: "12413", description: "Tenant Receivable offset" },
      ],
    };
  }
  if (action === "cancel") {
    return {
      action,
      title: "Confirm PDC Cancellation",
      description: `You are cancelling Cheque #${chequeNo} (${tenantName}) of ${fmtAmt} before presentation.`,
      icon: <XCircle className="h-5 w-5 text-rose-600" />,
      color: "red",
      newStatus: "Cancelled",
      newSharedStatus: "cancelled",
      impacts: [
        { type: "Debit",  account: "Customer(PDC) - Unit Account", code: "21400", description: "Customer PDC liability reversed" },
        { type: "Credit", account: "PDC In Hand",                  code: "12900", description: "PDC In Hand holding reversed" },
      ],
    };
  }
  // return — 4 GL lines (paired)
  return {
    action,
    title: "Confirm PDC Cheque Return / Dishonour",
    description: `You are executing Cheque Return / Bounce for Cheque #${chequeNo} (${tenantName}) of ${fmtAmt}.`,
    icon: <RotateCcw className="h-5 w-5 text-red-600" />,
    color: "red",
    newStatus: "Returned",
    newSharedStatus: "bounced",
    impacts: [
      { type: "Debit",  account: "PDC In Hand",                  code: "12900", description: "Cheque physically returned to hand (Dr 12900)" },
      { type: "Credit", account: "Bank Account",                 code: "12000", description: "Bank Account clawback on dishonour (Cr 12000)" },
      { type: "Debit",  account: "Tenant Rent Receivable",       code: "12413", description: "Tenant dues restored (Dr 12413)" },
      { type: "Credit", account: "Customer(PDC) - Unit Account", code: "21400", description: "Customer(PDC) liability reversed (Cr 21400)" },
    ],
  };
}

// ── GL Confirmation Modal ─────────────────────────────────────────────────────
interface GlConfirmModalProps {
  open: boolean;
  config: ActionConfig | null;
  amount: number;
  loading: boolean;
  cancelReason?: string;
  onCancelReasonChange?: (reason: string) => void;
  bankAccounts?: CompanyBankAccount[];
  selectedBankAccountId?: string;
  onBankAccountIdChange?: (id: string) => void;
  /** Clearing a cheque that was already deposited: the bank it was deposited to, shown read-only. */
  lockedBankAccountId?: string | null;
  depositSlipNo?: string;
  onDepositSlipNoChange?: (slip: string) => void;
  depositDate?: string;
  onDepositDateChange?: (date: string) => void;
  dishonorReason?: string;
  onDishonorReasonChange?: (val: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

function GlConfirmModal({
  open,
  config,
  amount,
  loading,
  cancelReason,
  onCancelReasonChange,
  bankAccounts = DEFAULT_COMPANY_BANK_ACCOUNTS,
  selectedBankAccountId,
  onBankAccountIdChange,
  lockedBankAccountId,
  depositSlipNo,
  onDepositSlipNoChange,
  depositDate,
  onDepositDateChange,
  dishonorReason,
  onDishonorReasonChange,
  onConfirm,
  onCancel,
}: GlConfirmModalProps) {
  if (!config) return null;
  const fmtAmt = `QAR ${amount.toLocaleString()}`;
  const colorMap: Record<string, string> = {
    blue: "border-blue-200 bg-blue-50/70",
    emerald: "border-emerald-200 bg-emerald-50/70",
    red: "border-red-200 bg-red-50/70",
  };
  const badgeColorMap: Record<string, string> = {
    blue: "bg-blue-100 text-blue-800",
    emerald: "bg-emerald-100 text-emerald-800",
    red: "bg-red-100 text-red-800",
  };

  const activeBankAccounts = useMemo(() => {
    return (bankAccounts || []).filter(
      (b) => (b as any).status !== "Inactive" && (b as any).status !== "inactive"
    );
  }, [bankAccounts]);

  const selectedBank =
    activeBankAccounts.find((b) => b.id === selectedBankAccountId) ||
    activeBankAccounts[0] ||
    bankAccounts[0];

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onCancel(); }}>
      <DialogContent className="sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {config.icon}
            {config.title}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground mt-1">
            {config.description}
          </DialogDescription>
        </DialogHeader>

        {config.action === "cancel" && (
          <div className="space-y-1.5 py-1 text-xs">
            <Label className="font-semibold text-xs text-foreground">
              Cancellation Reason <span className="text-destructive">*</span>
            </Label>
            <Textarea
              rows={2}
              placeholder="e.g. Tenant replaced with online transfer, date error..."
              value={cancelReason || ""}
              onChange={(e) => onCancelReasonChange?.(e.target.value)}
              className="text-xs"
            />
            <Label className="font-semibold text-xs text-foreground pt-1 block">
              Cancellation Date <span className="text-destructive">*</span>
            </Label>
            <Input
              type="date"
              value={depositDate || ""}
              onChange={(e) => onDepositDateChange?.(e.target.value)}
              className="h-8 text-xs w-44"
            />
          </div>
        )}

        {config.action === "return" && (
          <div className="space-y-2 py-1 bg-rose-50/70 dark:bg-rose-950/20 p-3.5 rounded-lg border border-rose-200 dark:border-rose-800">
            <div className="flex items-center justify-between">
              <Label className="font-semibold text-xs text-rose-950 dark:text-rose-100 flex items-center gap-1.5">
                <Scale className="h-3.5 w-3.5 text-rose-600" />
                سبب الارتجاع المصرفي (Bank Dishonor Memo Reason) <span className="text-destructive">*</span>
              </Label>
              <Badge variant="outline" className="text-[9px] font-mono border-rose-300 text-rose-700 bg-background">
                Article 357 Penal Code
              </Badge>
            </div>
            <select
              value={dishonorReason || "عدم كفاية الرصيد (Insufficient Funds)"}
              onChange={(e) => onDishonorReasonChange?.(e.target.value)}
              className="w-full h-8 text-xs border rounded-md px-2 bg-background font-medium"
            >
              <option value="عدم كفاية الرصيد (Insufficient Funds)">عدم كفاية الرصيد (Insufficient Funds - QCB Code 01)</option>
              <option value="اختلاف التوقيع (Signature Mismatch)">اختلاف التوقيع (Signature Mismatch - QCB Code 02)</option>
              <option value="الحساب مغلق (Account Closed)">الحساب مغلق (Account Closed - QCB Code 03)</option>
              <option value="أمر إيقاف صرف (Stop Payment Order)">أمر إيقاف صرف (Stop Payment Order - QCB Code 04)</option>
            </select>
            <p className="text-[10px] text-rose-700 dark:text-rose-300">
              * Categorized return memo enables automated 7-Day Legal Notice (Article 357) and Rental Dispute Committee (RDC) dossier filing.
            </p>
            <Label className="font-semibold text-xs text-rose-950 dark:text-rose-100 pt-1 block">
              Return / Bounce Date <span className="text-destructive">*</span>
            </Label>
            <Input
              type="date"
              value={depositDate || ""}
              onChange={(e) => onDepositDateChange?.(e.target.value)}
              className="h-8 text-xs w-44 bg-background"
            />
          </div>
        )}

        {(config.action === "deposit" || config.action === "clear") && (
          <div className="space-y-3 py-1 bg-muted/40 p-3.5 rounded-lg border">
            <div className="flex items-center justify-between">
              <Label className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                <Landmark className="h-3.5 w-3.5 text-blue-600" />
                Deposit to Bank Account <span className="text-destructive">*</span>
              </Label>
              {selectedBank && (
                <Badge variant="outline" className="text-[10px] font-mono bg-background border-blue-300 text-blue-700">
                  GL {selectedBank.glCode}
                </Badge>
              )}
            </div>

            {config.action === "clear" && lockedBankAccountId && (() => {
              const lb = activeBankAccounts.find((b) => String(b.id) === String(lockedBankAccountId));
              return lb ? (
                <div className="rounded-md border bg-background px-3 py-2 text-xs">
                  <div className="font-semibold">{lb.accountTitle} ({lb.bankName})</div>
                  <div className="text-[10px] text-muted-foreground font-mono">IBAN: {lb.iban} • GL {lb.glCode}</div>
                  <div className="text-[10px] text-muted-foreground mt-1">The cheque was deposited to this account, so it clears here.</div>
                </div>
              ) : null;
            })()}
            {!(config.action === "clear" && lockedBankAccountId && activeBankAccounts.some((b) => String(b.id) === String(lockedBankAccountId))) && (
            <Select
              value={selectedBankAccountId || selectedBank?.id}
              onValueChange={(val) => onBankAccountIdChange?.(val)}
            >
              <SelectTrigger className="text-xs bg-background">
                <SelectValue placeholder="Select Destination Bank Account" />
              </SelectTrigger>
              <SelectContent>
                {activeBankAccounts.map((b) => (
                  <SelectItem key={b.id} value={b.id} className="text-xs">
                    <div className="flex flex-col py-0.5">
                      <span className="font-semibold">{b.accountTitle} ({b.bankName})</span>
                      <span className="text-[10px] text-muted-foreground font-mono">IBAN: {b.iban} • GL {b.glCode}</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">{config.action === "clear" ? "Clearing Date (as per bank statement)" : "Deposit Date"}</Label>
                <Input
                  type="date"
                  value={depositDate || new Date().toISOString().split("T")[0]}
                  onChange={(e) => onDepositDateChange?.(e.target.value)}
                  className="text-xs h-8 bg-background"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Deposit Slip / Ref #</Label>
                <Input
                  type="text"
                  placeholder="e.g. SLIP-884920"
                  value={depositSlipNo || ""}
                  onChange={(e) => onDepositSlipNoChange?.(e.target.value)}
                  className="text-xs h-8 bg-background"
                />
              </div>
            </div>
          </div>
        )}

        {/* GL Impact Table */}
        <div className={`rounded-lg border p-3.5 space-y-2.5 ${colorMap[config.color] || "border-muted bg-muted/10"}`}>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <AlertTriangle className="h-3.5 w-3.5" />
            General Ledger / COA Accounts Impacted
          </div>
          <div className="space-y-2">
            {config.impacts.map((impact, i) => {
              const isDepositBankLine = config.action === "deposit" && impact.type === "Debit" && selectedBank;
              const accountLabel = isDepositBankLine ? selectedBank.accountTitle : impact.account;
              const glCode = isDepositBankLine ? selectedBank.glCode : impact.code;
              const desc = isDepositBankLine
                ? `Cash received into ${selectedBank.bankName} (${selectedBank.accountNumber || selectedBank.iban})`
                : impact.description;

              return (
                <div key={i} className="flex items-start gap-2.5 bg-background/85 rounded-md px-3 py-2 border shadow-sm">
                  <div className="mt-0.5">
                    {impact.type === "Debit"
                      ? <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                      : <ArrowDownLeft className="h-4 w-4 text-amber-600" />
                    }
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${impact.type === "Debit" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                        {impact.type}
                      </span>
                      <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${badgeColorMap[config.color]}`}>
                        GL {glCode}
                      </span>
                      <span className="text-xs font-semibold">{accountLabel}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{desc}</p>
                  </div>
                  <div className="text-xs font-mono font-bold tabular-nums">{fmtAmt}</div>
                </div>
              );
            })}
          </div>

          <div className="text-[11px] text-muted-foreground border-t border-border/50 pt-2">
            Double-entry transactions will be posted simultaneously to maintain trial balance integrity and persist directly to the database.
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
          <Button
            onClick={onConfirm}
            disabled={loading || ((config.action === "cancel" || config.action === "return") && !depositDate) || (config.action === "cancel" && !cancelReason?.trim())}
            className={config.color === "red" ? "bg-red-600 hover:bg-red-700 text-white" : config.color === "emerald" ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}
          >
            {loading ? <><Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> Processing…</> : `Confirm ${config.action === "deposit" ? "Deposit" : config.action === "clear" ? "Clear" : config.action === "cancel" ? "Cancel Cheque" : "Return"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const RECEIPT_HISTORY_STORAGE_KEY = "zyno-pdc-cash-receipts-v2";

function loadSavedReceiptHistory(): Record<string, TenantReceiptDetails[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = kvStore.getItem(RECEIPT_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed: Record<string, TenantReceiptDetails[]> = JSON.parse(raw);
    kvStore.setItem(RECEIPT_HISTORY_STORAGE_KEY, JSON.stringify(parsed));
    return parsed;
  } catch {
    return {};
  }
}

function saveReceiptHistory(history: Record<string, TenantReceiptDetails[]>) {
  if (typeof window === "undefined") return;
  try {
    kvStore.setItem(RECEIPT_HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch { /* ignore */ }
}

// ── Main Component ────────────────────────────────────────────────────────────
export function PdcManagement() {
  const routeSearch = useSearch({ strict: false }) as { collect?: string };
  const { pdcs: sharedPdcs, setPdcs: setSharedPdcs, leases, units, customers } = useAppData();
  const { addCashBookEntry, addVoucher, refreshFinanceData } = useFinanceStore();
  const [pdcs, setPdcs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<TenantReceiptDetails | null>(null);
  // Per-PDC receipt history: cheque_number -> list of TenantReceiptDetails (one per partial payment)
  const [receiptHistory, setReceiptHistory] = useState<Record<string, TenantReceiptDetails[]>>(loadSavedReceiptHistory);
  const [receiptHistoryOpen, setReceiptHistoryOpen] = useState(false);
  const [receiptHistoryPdc, setReceiptHistoryPdc] = useState<any | null>(null);
  const [receiptHistoryIndex, setReceiptHistoryIndex] = useState(0);

  // GL Confirm Modal state
  const [glConfirmOpen, setGlConfirmOpen] = useState(false);
  const [pendingActionPdc, setPendingActionPdc] = useState<any | null>(null);
  const [pendingAction, setPendingAction] = useState<"deposit" | "clear" | "return" | "cancel" | null>(null);
  const [lockedBankAccountId, setLockedBankAccountId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [dishonorReason, setDishonorReason] = useState("عدم كفاية الرصيد (Insufficient Funds)");

  // Cash Replacement Modal state
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [cashStep, setCashStep] = useState<1 | 2>(1);
  const [cashPdc, setCashPdc] = useState<any | null>(null);
  const [cashAmount, setCashAmount] = useState("");
  const [cashReceiptDate, setCashReceiptDate] = useState(new Date().toISOString().split("T")[0]);
  const [cashNotes, setCashNotes] = useState("");
  const [cashCollectorName, setCashCollectorName] = useState("Finance Department");
  // The employee who took the cash: saved on the cash voucher for the Employee Cash Collection Statement.
  const [cashCollectorId, setCashCollectorId] = useState("");
  const [collectors, setCollectors] = useState<{ id: string; name: string; code?: string | null }[]>([]);
  useEffect(() => {
    apiRequest("/api/accounting/collectors")
      .then((r: any) => setCollectors(Array.isArray(r?.data) ? r.data : []))
      .catch(() => setCollectors([]));
  }, []);

  // Bank Transfer Modal state
  const [bankTransferModalOpen, setBankTransferModalOpen] = useState(false);
  const [bankTransferStep, setBankTransferStep] = useState<1 | 2>(1);
  const [bankTransferPdc, setBankTransferPdc] = useState<any | null>(null);
  const [bankTransferAmount, setBankTransferAmount] = useState("");
  const [bankTransferDate, setBankTransferDate] = useState(new Date().toISOString().split("T")[0]);
  const [bankTransferRef, setBankTransferRef] = useState("");
  const [bankTransferRemittingBank, setBankTransferRemittingBank] = useState("");
  const [bankTransferNotes, setBankTransferNotes] = useState("");
  const [bankTransferBankAccountId, setBankTransferBankAccountId] = useState("");

  // Manage Bank Details modal state
  const [manageBankModalOpen, setManageBankModalOpen] = useState(false);
  const [bankEditMode, setBankEditMode] = useState<"add" | "edit">("edit");
  const [bankForm, setBankForm] = useState<CompanyBankAccount>({
    id: "",
    bankName: "",
    accountTitle: "",
    accountNumber: "",
    iban: "",
    glCode: "12000001",
    glName: "",
    currency: "QAR",
    branch: "",
    swiftCode: "",
    status: "Active",
  });

  // Add PDC Modal state
  type AddPdcRow = {
    id: string;
    chequeNo: string;
    bank: string;
    chequeDate: string;
    period: string;
    amount: string;
    file?: File;
  };

  const [addPdcOpen, setAddPdcOpen] = useState(false);
  const [addPdcLoading, setAddPdcLoading] = useState(false);
  // Ledger date of the PDC Received entries posted when cheques are registered (defaults to today).
  const [pdcTransactionDate, setPdcTransactionDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [collectionType, setCollectionType] = useState<
    "PDC" | "Direct Bank Transfer" | "Direct Security Deposit Transfer" | "Direct Kahramaa Deposit Transfer" | "Other Amount"
  >("PDC");
  const [directBankTransferAccount, setDirectBankTransferAccount] = useState("100001011781"); // Default: Al Ameen (Oryx) Dukhan Bank
  const [directBankTransferRef, setDirectBankTransferRef] = useState("");
  const [directBankTransferDate, setDirectBankTransferDate] = useState(new Date().toISOString().split("T")[0]);
  const [otherCollectionAmount, setOtherCollectionAmount] = useState("");
  const [otherCollectionDescription, setOtherCollectionDescription] = useState("");
  const [batchPdcFile, setBatchPdcFile] = useState<File | null>(null);
  const [selectedLeaseId, setSelectedLeaseId] = useState("");
  const blankPdcRow = (): AddPdcRow => ({
    id: "1",
    chequeNo: "",
    bank: "Qatar National Bank (QNB)",
    chequeDate: new Date().toISOString().split("T")[0],
    period: "Rent Instalment",
    amount: "",
  });
  const [addPdcRows, setAddPdcRows] = useState<AddPdcRow[]>(() => [blankPdcRow()]);
  // Every new collection starts blank, without the last tenant, cheques or amounts.
  function openNewCollection(type: typeof collectionType) {
    setCollectionType(type);
    setSelectedLeaseId("");
    setAddPdcRows([blankPdcRow()]);
    setOtherCollectionAmount("");
    setOtherCollectionDescription("");
    setDirectBankTransferRef("");
    setDirectBankTransferDate(new Date().toISOString().split("T")[0]);
    setPdcTransactionDate(new Date().toISOString().slice(0, 10));
    setBatchPdcFile(null);
    setAddPdcOpen(true);
  }
  const [genCount, setGenCount] = useState("12");
  const [genPrefix, setGenPrefix] = useState("PDC-Flat14-");
  const [genStartNo, setGenStartNo] = useState("1");
  const [genStartDate, setGenStartDate] = useState(new Date().toISOString().split("T")[0]);

  useEffect(() => {
    if (routeSearch.collect === "1") setAddPdcOpen(true);
  }, [routeSearch.collect]);


  // ── Multi-Dimensional Filters ──────────────────────────────────────────────
  const [selectedProperty, setSelectedProperty] = useState("all");
  const [selectedUnit, setSelectedUnit] = useState("all");
  const [selectedCustomer, setSelectedCustomer] = useState("all");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortField, setSortField] = useState<"cheque_date" | "cheque_number" | "tenant_name" | "amount">("cheque_date");
  const [sortAsc, setSortAsc] = useState<boolean>(false); // Descending order based on date default

  // Load data from DB & context smoothly on mount and subscribe to realtime DB updates
  useEffect(() => {
    load(true);
    // Several events fire for one change (and the realtime channel fires once per row), each used to start a full
    // reload. Collapse a burst into a single reload.
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    const handleSync = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => { load(false); }, 1500);
    };
    window.addEventListener("pdcs_updated", handleSync);
    window.addEventListener("finance_vouchers_updated", handleSync);

    const channel = db
      .channel("pdc-management:live")
      .on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table: "fin_pdc_register" },
        () => { handleSync(); }
      )
      .on(
        "postgres_changes" as any,
        { event: "UPDATE", schema: "public", table: "pdcs" },
        () => { handleSync(); }
      )
      .on(
        "postgres_changes" as any,
        { event: "INSERT", schema: "public", table: "pdcs" },
        () => { handleSync(); }
      )
      .subscribe();

    return () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      db.removeChannel(channel);
      window.removeEventListener("pdcs_updated", handleSync);
      window.removeEventListener("finance_vouchers_updated", handleSync);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function load(showLoading = true) {
    if (showLoading && pdcs.length === 0) {
      setLoading(true);
    }
    try {
      // Helper to fetch all rows across PostgREST 1000-row default pages
      async function fetchAllRows<T = any>(
        queryFn: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>
      ): Promise<T[]> {
        let rows: T[] = [];
        let from = 0;
        const pageSize = 5000;
        while (true) {
          try {
            const res = await Promise.resolve(queryFn(from, from + pageSize - 1));
            if (res.error || !res.data || res.data.length === 0) break;
            rows = rows.concat(res.data);
            if (res.data.length < pageSize) break;
            from += pageSize;
          } catch {
            break;
          }
        }
        return rows;
      }

      // A SCHEDULED row is an empty placeholder slot created with the lease, not a cheque received: keep it out.
      const isPlaceholderSlot = (r: any) => String(r?.status || r?.status_pdc || "").trim().toUpperCase() === "SCHEDULED";
      const [rawFinRegisterAll, rawPdcsTable, finBanksRes, finBankAccountsRes, unitRows, propertyRows, customerRows, leaseRows, finVouchersRes] = await Promise.all([
        fetchAllRows((from, to) =>
          db
            .from("fin_pdc_register")
            .select("*")
            .order("cheque_date", { ascending: true })
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          db
            .from("pdcs")
            .select("*")
            .order("created_at", { ascending: true })
            .range(from, to)
        ),
        db.from("fin_banks").select("id, code, name"),
        db.from("fin_bank_accounts").select("id, bank_id, account_title, account_number"),
        // The register row carries unit_id / property_id / customer_id. Read those few columns directly so the names
        // never depend on the slow, system-wide data load finishing first.
        fetchAllRows((from, to) => db.from("units").select("id, unit_ref").range(from, to)),
        fetchAllRows((from, to) => db.from("properties").select("id, title").range(from, to)),
        fetchAllRows((from, to) => db.from("customers").select("id, full_name").range(from, to)),
        fetchAllRows((from, to) => db.from("leases").select("id, lease_number, unit_id, property_id, customer_id").range(from, to)),
        db
          .from("fin_vouchers")
          .select("voucher_number, voucher_type, voucher_date, description, total_amount")
          .or("voucher_number.ilike.VCH-PDC-REC-%,voucher_number.ilike.VCH-DEP-%,voucher_number.ilike.VCH-CLR-%")
          .limit(500),
      ]);
      const rawFinRegister = (rawFinRegisterAll || []).filter((r: any) => !isPlaceholderSlot(r));
      const rawPdcsFiltered = (rawPdcsTable || []).filter((r: any) => !isPlaceholderSlot(r));

      // Build bank name lookup tables (fin_pdc_register.bank_id commonly references fin_bank_accounts.id)
      const bankAccountById = new Map<number, { accountTitle: string; bankId?: number }>();
      for (const ba of finBankAccountsRes.data || []) {
        if (ba?.id != null) {
          bankAccountById.set(Number(ba.id), {
            accountTitle: String(ba.account_title || "").trim(),
            bankId: ba.bank_id != null ? Number(ba.bank_id) : undefined,
          });
        }
      }
      const bankById = new Map<number, string>();
      for (const b of finBanksRes.data || []) {
        if (b?.id != null) {
          bankById.set(Number(b.id), String(b.name || b.code || "").trim());
        }
      }
      const resolveBankLabel = (row: any, fallbackBank?: string): string => {
        if (row?.bank_name) return String(row.bank_name);
        if (row?.bank) return String(row.bank);
        if (row?.bank_id != null) {
          // bank_id is the id of the bank itself (fin_banks), not of a company bank account.
          const bid = Number(row.bank_id);
          if (bankById.get(bid)) return bankById.get(bid)!;
        }
        return fallbackBank || "";
      };

      // Normalize statuses
      const normalizeStatus = (raw: string | null | undefined): string => {
        const s = (raw || "").trim().toLowerCase();
        if (s === "deposited") return "Deposited";
        if (s === "cleared") return "Cleared";
        if (s === "bounced" || s === "returned") return "Returned";
        if (s === "cancelled") return "Cancelled";
        if (s === "replaced") return "Replaced";
        if (s === "partial cash" || s === "partial_cash") return "Partial Cash";
        return "In Hand";
      };

      const statusRank = (status: string): number => {
        const s = normalizeStatus(status);
        if (s === "Cleared") return 5;
        if (s === "Returned" || s === "Replaced" || s === "Cancelled") return 4;
        if (s === "Partial Cash") return 3;
        if (s === "Deposited") return 2;
        return 1;
      };

      // Helper to normalize date strings to YYYY-MM-DD
      const toYmd = (val: any): string => {
        if (!val) return "";
        if (typeof val === "string") return val.split("T")[0];
        try {
          return new Date(val).toISOString().split("T")[0];
        } catch {
          return "";
        }
      };

      const daysDiff = (d1: string, d2: string): number => {
        if (!d1 || !d2) return 9999;
        const t1 = new Date(d1).getTime();
        const t2 = new Date(d2).getTime();
        if (isNaN(t1) || isNaN(t2)) return 9999;
        return Math.abs(Math.round((t1 - t2) / 86400000));
      };

      // Step 0: Index units, leases, vouchers & local overrides for deterministic enrichment of unlinked register rows
      const unitsMap = new Map<string, any>();
      (units || []).forEach(u => {
        if (u.unit) unitsMap.set(u.unit.toLowerCase().trim(), u);
      });
      const leasesByUnit = new Map<string, any>();
      const leasesById = new Map<string, any>();
      (leases || []).forEach(l => {
        if (l.unit) leasesByUnit.set(String(l.unit).toLowerCase().trim(), l);
        if (l.id) leasesById.set(String(l.id), l);
        // fin_pdc_register.lease_id is the lease's database id; the lease's own id here is its lease number.
        if ((l as any).reservationId) leasesById.set(String((l as any).reservationId), l);
      });

      const localHintsByChq = new Map<string, any[]>();
      const pushHint = (chqVal: any, item: any) => {
        const key = String(chqVal || "").trim();
        if (!key) return;
        const arr = localHintsByChq.get(key) || [];
        arr.push(item);
        localHintsByChq.set(key, arr);
      };
      for (const sp of sharedPdcs || []) {
        pushHint(sp.chequeNo || (sp as any).cheque_number, sp);
      }
      // Index voucher descriptions e.g. "PDC Collected – 1000014 (Mr. Anupam Gupta Ashok K Gupta - OS41-06)"
      const voucherHintsByChq = new Map<string, Array<{ amount: number; unit: string; tenant: string; isCleared: boolean; voucherDate: string }>>();
      for (const v of finVouchersRes.data || []) {
        const vNo = String(v.voucher_number || "").trim();
        const chqMatch = /^(?:VCH-PDC-REC-|VCH-DEP-CLR-|VCH-DEP-|VCH-CLR-)(\d+)$/i.exec(vNo);
        const chqKey = chqMatch?.[1];
        if (!chqKey) continue;
        const desc = String(v.description || "");
        const parenMatch = /\(([^()]+)\s+-\s+([A-Z0-9-]+)\)\s*$/i.exec(desc);
        const tenant = parenMatch?.[1]?.trim() || "";
        const unit = parenMatch?.[2]?.trim() || "";
        const arr = voucherHintsByChq.get(chqKey) || [];
        arr.push({
          amount: Number(v.total_amount) || 0,
          unit,
          tenant,
          isCleared: vNo.toUpperCase().startsWith("VCH-CLR-"),
          voucherDate: toYmd(v.voucher_date),
        });
        voucherHintsByChq.set(chqKey, arr);
      }

      const unitNameById = new Map<string, string>((unitRows || []).map((u: any) => [String(u.id), String(u.unit_ref || "")]));
      const propertyNameById = new Map<string, string>((propertyRows || []).map((x: any) => [String(x.id), String(x.title || "")]));
      const customerNameById = new Map<string, string>((customerRows || []).map((x: any) => [String(x.id), String(x.full_name || "")]));

      // Register rows saved by the bulk upload carry only the lease number: take unit, property and customer from it.
      const leaseLinkByKey = new Map<string, any>();
      for (const l of leaseRows || []) {
        if (l.id) leaseLinkByKey.set(String(l.id), l);
        if (l.lease_number) leaseLinkByKey.set(String(l.lease_number), l);
      }

      const enrichFinRow = (f: any) => {
        if (f.lease_id && (!f.unit_id || !f.property_id || !f.customer_id)) {
          const ll = leaseLinkByKey.get(String(f.lease_id));
          if (ll) f = { ...f, unit_id: f.unit_id || ll.unit_id, property_id: f.property_id || ll.property_id, customer_id: f.customer_id || ll.customer_id };
        }
        const chq = String(f.cheque_number || "").trim();
        const fDate = toYmd(f.cheque_date || f.created_at);
        const fAmt = Number(f.amount) || 0;

        let uRef = String(f.unit_name || f.unit_ref || (f.unit_id ? unitNameById.get(String(f.unit_id)) : "") || "").trim();
        let tenantName = String(f.tenant_name || (f.customer_id ? customerNameById.get(String(f.customer_id)) : "") || "").trim();
        let propName = String(f.property_name || f.property_code || (f.property_id ? propertyNameById.get(String(f.property_id)) : "") || "").trim();
        let leaseId = f.lease_id;
        let hintedBank: string | undefined;

        // A PDC saved with its lease ID takes the unit, property and tenant from that lease.
        const leaseById = leaseId ? leasesById.get(String(leaseId)) : undefined;
        if (leaseById) {
          uRef = uRef || String(leaseById.unit || "").trim();
          tenantName = tenantName || String(leaseById.tenantName || "").trim();
          propName = propName || String(leaseById.property || "").trim();
        }

        const localMatches = (localHintsByChq.get(chq) || []).filter(h => {
          const hAmt = Number(h.amount) || 0;
          const hDate = toYmd(h.date || h.dueDate || h.cheque_date);
          const amtOk = !fAmt || !hAmt || Math.abs(hAmt - fAmt) < 0.01;
          const dateOk = !fDate || !hDate || daysDiff(hDate, fDate) <= 2;
          return amtOk && dateOk;
        });
        const bestLocal = localMatches[0];
        if (bestLocal) {
          uRef = uRef || String(bestLocal.unit || bestLocal.unit_ref || bestLocal.unit_name || "").trim();
          tenantName = tenantName || String(bestLocal.tenantName || bestLocal.payerName || bestLocal.tenant_name || "").trim();
          propName = propName || String(bestLocal.property || bestLocal.property_name || "").trim();
          leaseId = leaseId || bestLocal.leaseId || bestLocal.lease_id;
          hintedBank = bestLocal.bank || bestLocal.bank_name;
        }

        const vHints = (voucherHintsByChq.get(chq) || []).filter(vh => !fAmt || !vh.amount || Math.abs(vh.amount - fAmt) < 0.01);
        const vWithUnit = vHints.find(vh => vh.unit);
        if (vWithUnit) {
          uRef = uRef || vWithUnit.unit;
          tenantName = tenantName || vWithUnit.tenant;
        }

        if (uRef) {
          const unitMatch = unitsMap.get(uRef.toLowerCase());
          const leaseMatch = leasesByUnit.get(uRef.toLowerCase());
          if (!tenantName || tenantName === "—" || tenantName.toLowerCase() === "tenant") {
            tenantName = unitMatch?.currentTenant || leaseMatch?.tenantName || tenantName;
          }
          if (!propName || propName === "—") {
            propName = unitMatch?.property || leaseMatch?.property || resolvePropertyFromUnitCode(uRef) || propName;
          }
          leaseId = leaseId || leaseMatch?.id;
        }

        const bankName = resolveBankLabel(f, hintedBank);
        return {
          ...f,
          _enriched_unit: uRef,
          _enriched_tenant: tenantName,
          _enriched_property: propName,
          _enriched_lease_id: leaseId,
          _enriched_bank: bankName,
        };
      };

      // Step 1: Index enriched fin_pdc_register by original_pdc_id and cheque_number
      const enrichedFinRegister = rawFinRegister.map(enrichFinRow);
      const finByOriginalId = new Map<number, any>();
      const finByCheque = new Map<string, any[]>();
      for (const f of enrichedFinRegister) {
        const entry = { ...f, _used: false };
        if (f.original_pdc_id != null) {
          finByOriginalId.set(Number(f.original_pdc_id), entry);
        }
        const chq = String(f.cheque_number || "").trim();
        if (!chq) continue;
        const list = finByCheque.get(chq) || [];
        list.push(entry);
        finByCheque.set(chq, list);
      }

      // The register holds the lease's database id or its number; compare on the number.
      const leaseNoOf = (ref: any) => String(leaseLinkByKey.get(String(ref || ""))?.lease_number || ref || "").trim();
      const isSameLogicalPdc = (existing: any, chq: string, uRef: string, amt: number, dateStr: string, leaseRef?: any) => {
        if (String(existing.cheque_number || "").trim() !== chq) return false;
        // Two leases never share a cheque, even on one unit (a renewal can repeat the earlier lease's cheque numbers).
        const leaseA = leaseNoOf(existing.lease_id);
        const leaseB = leaseNoOf(leaseRef);
        if (leaseA && leaseB && leaseA !== leaseB) return false;
        const exUnit = String(existing.unit_ref || "").trim();
        if (uRef && exUnit && exUnit !== "—") {
          return exUnit.toLowerCase() === uRef.toLowerCase();
        }
        if (uRef !== "" && exUnit === "—") {
          return Math.abs((Number(existing.amount) || 0) - amt) < 0.01 && daysDiff(toYmd(existing.cheque_date), dateStr) <= 2;
        }
        if (!uRef && exUnit && exUnit !== "—") {
          return Math.abs((Number(existing.amount) || 0) - amt) < 0.01 && daysDiff(toYmd(existing.cheque_date), dateStr) <= 2;
        }
        return Math.abs((Number(existing.amount) || 0) - amt) < 0.01 && daysDiff(toYmd(existing.cheque_date), dateStr) <= 2;
      };

      // Step 3: Primary dataset is pdcs table (authoritative for property, unit, tenant, date, amount)
      const dbDataMap = new Map<string, any>();

      for (const p of rawPdcsFiltered) {
        const chq = String(p.cheque_number || p.id || "").trim();
        const pDate = toYmd(p.maturity_date || p.cheque_date || p.deposit_date || p.created_at);
        const pAmt = Number(p.amount) || 0;
        const sl = p.sl_no != null ? Number(p.sl_no) : null;
        const propName = (p.property_code || p.property_name || "").trim();
        const unitName = (p.unit_name || p.unit_ref || "").trim();

        // Deterministic matching: 1. Try original_pdc_id === p.sl_no first
        let matchedFin: any = null;
        if (sl != null && finByOriginalId.has(sl)) {
          const candidate = finByOriginalId.get(sl);
          if (!candidate._used) {
            matchedFin = candidate;
          }
        }

        // 2. Otherwise match with fin_pdc_register candidates without crossing units
        if (!matchedFin) {
          const candidates = (finByCheque.get(chq) || []).filter(c => {
            if (c._used) return false;
            if (c._enriched_unit && unitName && c._enriched_unit.toLowerCase() !== unitName.toLowerCase()) {
              return false;
            }
            return true;
          });

          // 2a. Exact amount + close date (within 2 days for timezone tolerance)
          matchedFin = candidates.find(c => {
            const cDate = toYmd(c.cheque_date || c.maturity_date);
            return Math.abs(Number(c.amount) - pAmt) < 0.01 && daysDiff(cDate, pDate) <= 2;
          }) || null;

          // 2b. If only 1 candidate remains and amounts match, match it
          if (!matchedFin && candidates.length === 1 && Math.abs(Number(candidates[0].amount) - pAmt) < 0.01) {
            matchedFin = candidates[0];
          }
        }

        // Collect any duplicate unlinked fin rows belonging to the exact same cheque/unit so status updates sync all duplicates
        const matchedFinIds: number[] = [];
        if (matchedFin) {
          matchedFin._used = true;
          matchedFinIds.push(Number(matchedFin.id));
          if (matchedFin.original_pdc_id == null && matchedFin.unit_id == null) {
            for (const c of finByCheque.get(chq) || []) {
              if (!c._used && c.original_pdc_id == null && c.unit_id == null && leaseNoOf(c.lease_id) === leaseNoOf(matchedFin.lease_id) && Math.abs(Number(c.amount) - pAmt) < 0.01 && daysDiff(toYmd(c.cheque_date), pDate) <= 2) {
                c._used = true;
                matchedFinIds.push(Number(c.id));
              }
            }
          }
        }

        let tenantName = (p.tenant_name || p.drawer_name || "").trim();

        if ((!tenantName || tenantName === "—" || tenantName.toLowerCase() === "tenant") && unitName) {
          const unitMatch = unitsMap.get(unitName.toLowerCase());
          if (unitMatch?.currentTenant) {
            tenantName = unitMatch.currentTenant;
          }
        }

        const pStatus = normalizeStatus(p.status || p.status_pdc);
        const fStatus = matchedFin ? normalizeStatus(matchedFin.status) : "In Hand";
        let finalStatus = statusRank(fStatus) >= statusRank(pStatus) ? fStatus : pStatus;

        const rowKey = String(p.id);
        dbDataMap.set(rowKey, {
          id: p.id,
          pdcs_id: p.id,
          fin_id: matchedFin?.id,
          duplicate_fin_ids: matchedFinIds,
          entry_date: p.created_at ? toYmd(p.created_at) : (matchedFin?.created_at ? toYmd(matchedFin.created_at) : "2026-08-01"),
          cheque_date: pDate || toYmd(matchedFin?.cheque_date) || "2026-08-01",
          cheque_number: p.cheque_number || chq,
          amount: pAmt || Number(matchedFin?.amount) || 0,
          paid_amount: (p as any).paid_amount != null ? Number((p as any).paid_amount) : (matchedFin?.paid_amount != null ? Number(matchedFin.paid_amount) : undefined),
          status: finalStatus,
          bank_name: p.bank || matchedFin?._enriched_bank || "",
          property_name: propName || matchedFin?._enriched_property || "—",
          unit_ref: unitName || matchedFin?._enriched_unit || "—",
          tenant_name: tenantName && tenantName !== "Tenant" ? tenantName : (matchedFin?._enriched_tenant || "—"),
          lease_id: p.lease_id || matchedFin?._enriched_lease_id,
          lease_start: p.rent_from_date || p.lease_start,
          lease_end: p.rent_to_date || p.lease_end,
          monthly_rent: pAmt || 0,
          _source: "pdcs_table",
        });
      }

      // Step 4: Include standalone fin_pdc_register rows, collapsing unlinked duplicates deterministically
      for (const f of Array.from(finByCheque.values()).flat()) {
        if (f._used) continue;
        const chq = String(f.cheque_number || f.id || "").trim();
        const fDate = toYmd(f.cheque_date || f.created_at);
        const fAmt = Number(f.amount) || 0;
        const uRef = String(f._enriched_unit || "").trim();
        if (!chq) continue;

        const existingMatch = Array.from(dbDataMap.values()).find(existing =>
          isSameLogicalPdc(existing, chq, uRef, fAmt, fDate, f._enriched_lease_id)
        );
        if (existingMatch) {
          f._used = true;
          const dupIds = new Set<number>(existingMatch.duplicate_fin_ids || []);
          dupIds.add(Number(f.id));
          if (existingMatch.fin_id) dupIds.add(Number(existingMatch.fin_id));
          existingMatch.duplicate_fin_ids = Array.from(dupIds);
          if (!existingMatch.fin_id) existingMatch.fin_id = f.id;
          const fNorm = normalizeStatus(f.status);
          if (statusRank(fNorm) > statusRank(existingMatch.status)) {
            existingMatch.status = fNorm;
          }
          if ((!existingMatch.unit_ref || existingMatch.unit_ref === "—") && uRef) existingMatch.unit_ref = uRef;
          if ((!existingMatch.property_name || existingMatch.property_name === "—") && f._enriched_property) {
            existingMatch.property_name = f._enriched_property;
          }
          if ((!existingMatch.tenant_name || existingMatch.tenant_name === "—") && f._enriched_tenant) {
            existingMatch.tenant_name = f._enriched_tenant;
          }
          if (!existingMatch.bank_name && f._enriched_bank) {
            existingMatch.bank_name = f._enriched_bank;
          }
          continue;
        }

        f._used = true;
        const rowKey = `fin-${f.id}`;
        dbDataMap.set(rowKey, {
          id: `fin-${f.id}`,
          fin_id: f.id,
          duplicate_fin_ids: [Number(f.id)],
          entry_date: f.created_at ? toYmd(f.created_at) : fDate,
          cheque_date: fDate,
          cheque_number: chq,
          amount: fAmt,
          status: normalizeStatus(f.status),
          bank_name: f._enriched_bank || "",
          property_name: f._enriched_property || "—",
          unit_ref: uRef || "—",
          tenant_name: f._enriched_tenant || "—",
          lease_id: f._enriched_lease_id,
          lease_start: f.lease_start || fDate,
          lease_end: f.lease_end,
          monthly_rent: fAmt,
          _source: "fin_pdc_register",
        });
      }

      // Step 6: Include sharedPdcs from AppData context if not already matched
      if (Array.isArray(sharedPdcs) && sharedPdcs.length > 0) {
        for (const sp of sharedPdcs) {
          const chq = String(sp.chequeNo || (sp as any).cheque_number || sp.id || "").trim();
          const uRef = String(sp.unit || (sp as any).unit_ref || (sp as any).unit_name || "").trim();
          const sDate = toYmd(sp.date || (sp as any).cheque_date);
          const sAmt = Number(sp.amount) || 0;
          if (!chq) continue;

          const existingMatch = Array.from(dbDataMap.values()).find(
            existing =>
              String(existing.id) === String(sp.id) ||
              (existing.fin_id != null && `fin-${existing.fin_id}` === String(sp.id)) ||
              isSameLogicalPdc(existing, chq, uRef, sAmt, sDate)
          );
          if (existingMatch) {
            if ((!existingMatch.unit_ref || existingMatch.unit_ref === "—") && uRef) existingMatch.unit_ref = uRef;
            if ((!existingMatch.property_name || existingMatch.property_name === "—") && (sp.property || (sp as any).property_name)) {
              existingMatch.property_name = sp.property || (sp as any).property_name;
            }
            if ((!existingMatch.tenant_name || existingMatch.tenant_name === "—") && (sp.tenantName || sp.payerName || (sp as any).tenant_name)) {
              existingMatch.tenant_name = sp.tenantName || sp.payerName || (sp as any).tenant_name;
            }
            continue;
          }

          const rowKey = `shared-${sp.id || chq}`;
          dbDataMap.set(rowKey, {
            id: sp.id,
            entry_date: sDate,
            cheque_date: sDate,
            cheque_number: chq,
            amount: sAmt,
            status: normalizeStatus(sp.status),
            bank_name: sp.bank || (sp as any).bank_name || "",
            property_name: sp.property || (sp as any).property_name || "—",
            unit_ref: uRef || "—",
            tenant_name: sp.tenantName || sp.payerName || (sp as any).tenant_name || "—",
            lease_id: sp.leaseId,
            lease_start: sp.tenureStart,
            lease_end: sp.tenureEnd,
            monthly_rent: sAmt,
            _source: "app_context",
          });
        }
      }

      // Step 7 removed: no static MS80-20 PDCs

      // Step 9: Guarantee Cheques Integration (Security Deposits & Kahramaa Deposits dated 31.12.2036)
      for (const sd of [] as typeof SECURITY_DEPOSIT_GUARANTEE_ENTRIES) {
        if (!sd.unitCode || Number(sd.amount) <= 0) continue;
        const uUpper = sd.unitCode.trim().toUpperCase();
        const chqRef = (sd.chequeRef || `GCHQ-${uUpper}`).trim();
        const exists = Array.from(dbDataMap.values()).some(
          existing => String(existing.cheque_number).trim().toLowerCase() === chqRef.toLowerCase() ||
                      (String(existing.unit_ref).trim().toUpperCase() === uUpper && existing.isGuaranteeCheque)
        );
        if (!exists) {
          const rowKey = `gchq-sd-${uUpper}`;
          dbDataMap.set(rowKey, {
            id: rowKey,
            entry_date: "2026-10-01",
            cheque_date: GUARANTEE_CHEQUE_DATE,
            cheque_number: chqRef,
            amount: Number(sd.amount),
            status: "In Hand",
            bank_name: "Guarantee Cheque (Undated / In Hand)",
            property_name: sd.property || resolvePropertyFromUnitCode(uUpper),
            unit_ref: sd.unitCode,
            tenant_name: sd.tenantName || "—",
            monthly_rent: Number(sd.amount),
            isGuaranteeCheque: true,
            notes: sd.description || `Guarantee Cheque — Security Deposit (${sd.tenantName} - ${sd.unitCode})`,
            _source: "guarantee_register",
          });
        }
      }

      for (const kd of [] as typeof KAHRAMAA_DEPOSIT_ENTRIES) {
        if (!kd.unitCode || kd.mode !== "Guarantee Cheque" || Number(kd.amount) <= 0) continue;
        const uUpper = kd.unitCode.trim().toUpperCase();
        const chqRef = `KAH-GCHQ-${uUpper}`;
        const exists = Array.from(dbDataMap.values()).some(
          existing => String(existing.cheque_number).trim().toLowerCase() === chqRef.toLowerCase() ||
                      (String(existing.unit_ref).trim().toUpperCase() === uUpper && existing.isGuaranteeCheque)
        );
        if (!exists) {
          const rowKey = `gchq-kah-${uUpper}`;
          const leaseMatch = (leases || []).find(l => String(l.unit).toUpperCase() === uUpper);
          const tName = leaseMatch?.tenantName || "—";
          dbDataMap.set(rowKey, {
            id: rowKey,
            entry_date: "2026-10-01",
            cheque_date: GUARANTEE_CHEQUE_DATE,
            cheque_number: chqRef,
            amount: Number(kd.amount),
            status: "In Hand",
            bank_name: "Guarantee Cheque (Undated / In Hand)",
            property_name: kd.property || resolvePropertyFromUnitCode(uUpper),
            unit_ref: kd.unitCode,
            tenant_name: tName,
            monthly_rent: Number(kd.amount),
            isGuaranteeCheque: true,
            notes: `Guarantee Cheque — Kahramaa Utility Deposit (${kd.unitCode})`,
            _source: "guarantee_register",
          });
        }
      }

      // Dataset merges pdcs table, standalone fin_pdc_register, and active renewal PDCs
      const allPdcs = Array.from(dbDataMap.values());
      setPdcs(allPdcs);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }

  // ── Ascending Sorted Dropdown Filter Options ────────────────────────────────
  const propertyOptions = useMemo(() => {
    const set = new Set<string>();
    pdcs.forEach(p => { if (p.property_name && p.property_name !== "—") set.add(String(p.property_name).trim()); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [pdcs]);

  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    pdcs.forEach(p => {
      if (selectedProperty !== "all" && p.property_name !== selectedProperty) return;
      if (p.unit_ref && p.unit_ref !== "—") set.add(String(p.unit_ref).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  }, [pdcs, selectedProperty]);

  const customerOptions = useMemo(() => {
    const set = new Set<string>();
    pdcs.forEach(p => { if (p.tenant_name && p.tenant_name !== "—") set.add(String(p.tenant_name).trim()); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [pdcs]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    pdcs.forEach(p => {
      if (p.cheque_date && p.cheque_date.length >= 7) {
        set.add(p.cheque_date.slice(0, 7));
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b)); // Ascending chronological
  }, [pdcs]);

  // ── Filtered & Sorted PDCs ─────────────────────────────────────────────────
  const filteredPdcs = useMemo(() => {
    return pdcs.filter(pdc => {
      // 1. Status Filter
      if (statusFilter !== "all") {
        if (statusFilter === "due" && pdc.status !== "In Hand" && pdc.status !== "Returned") return false;
        if (statusFilter === "posted" && pdc.status !== "Deposited" && pdc.status !== "Cleared") return false;
        if (statusFilter !== "due" && statusFilter !== "posted" && pdc.status?.toLowerCase() !== statusFilter.toLowerCase()) return false;
      }

      // 2. Property Filter
      if (selectedProperty !== "all" && pdc.property_name !== selectedProperty) return false;

      // 3. Unit Filter
      if (selectedUnit !== "all" && pdc.unit_ref !== selectedUnit) return false;

      // 4. Customer Name Filter
      if (selectedCustomer !== "all" && pdc.tenant_name !== selectedCustomer) return false;

      // 5. Month Filter
      if (selectedMonth !== "all") {
        if (!pdc.cheque_date || !pdc.cheque_date.startsWith(selectedMonth)) return false;
      }

      // 6. Date Range Filter
      if (fromDate) {
        if (!pdc.cheque_date || pdc.cheque_date < fromDate) return false;
      }
      if (toDate) {
        if (!pdc.cheque_date || pdc.cheque_date > toDate) return false;
      }

      // 7. General Text Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          (pdc.cheque_number && String(pdc.cheque_number).toLowerCase().includes(q)) ||
          (pdc.tenant_name && String(pdc.tenant_name).toLowerCase().includes(q)) ||
          (pdc.property_name && String(pdc.property_name).toLowerCase().includes(q)) ||
          (pdc.unit_ref && String(pdc.unit_ref).toLowerCase().includes(q)) ||
          (pdc.bank_name && String(pdc.bank_name).toLowerCase().includes(q));
        if (!matches) return false;
      }

      return true;
    }).sort((a, b) => {
      // Ascending / Descending sorting
      let comp = 0;
      if (sortField === "cheque_date") {
        comp = (a.cheque_date || "").localeCompare(b.cheque_date || "");
      } else if (sortField === "cheque_number") {
        comp = String(a.cheque_number || "").localeCompare(String(b.cheque_number || ""), undefined, { numeric: true });
      } else if (sortField === "tenant_name") {
        comp = String(a.tenant_name || "").localeCompare(String(b.tenant_name || ""));
      } else if (sortField === "amount") {
        comp = (Number(a.amount) || 0) - (Number(b.amount) || 0);
      }
      return sortAsc ? comp : -comp;
    });
  }, [pdcs, statusFilter, selectedProperty, selectedUnit, selectedCustomer, selectedMonth, fromDate, toDate, searchQuery, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredPdcs.length / PAGE_SIZE));
  const paginated = useMemo(() => {
    return filteredPdcs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  }, [filteredPdcs, page]);

  const pdcTotals = useMemo(() => computePdcTotals(filteredPdcs), [filteredPdcs]);
  const totalFilteredAmount = pdcTotals.activeTotal;

  // ── Bank Accounts & Deposit State ─────────────────────────────────────────
  const [bankAccounts, setBankAccounts] = useState<CompanyBankAccount[]>(DEFAULT_COMPANY_BANK_ACCOUNTS);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>("7");
  const [depositSlipNo, setDepositSlipNo] = useState<string>("");
  const [depositDate, setDepositDate] = useState<string>(new Date().toISOString().split("T")[0]);

  useEffect(() => {
    const loadAccounts = () => {
      fetchCompanyBankAccounts().then((accounts) => {
        const activeOnly = (accounts || []).filter(
          (a) => (a as any).status !== "Inactive" && (a as any).status !== "inactive"
        );
        if (activeOnly.length > 0) {
          setBankAccounts(activeOnly);
          setSelectedBankAccountId((prev) => {
            if (activeOnly.some((a) => a.id === prev)) return prev;
            const def = activeOnly.find((a) => a.isDefault) || activeOnly[0];
            return def ? def.id : activeOnly[0].id;
          });
        }
      });
    };
    loadAccounts();
    window.addEventListener("banks-updated", loadAccounts);
    return () => window.removeEventListener("banks-updated", loadAccounts);
  }, []);

  // ── Open GL Confirm Modal ──────────────────────────────────────────────────
  function openGlConfirm(pdc: any, action: "deposit" | "clear" | "return" | "cancel") {
    fetchCompanyBankAccounts().then((accounts) => {
      const activeOnly = (accounts || []).filter(
        (a) => (a as any).status !== "Inactive" && (a as any).status !== "inactive"
      );
      if (activeOnly.length > 0) {
        setBankAccounts(activeOnly);
        // Clearing a deposited cheque uses the bank it was deposited to; it is not chosen again.
        const depBank = action === "clear" && pdc?.bank_id != null
          ? activeOnly.find((a) => String(a.id) === String(pdc.bank_id)) : undefined;
        setLockedBankAccountId(depBank ? String(depBank.id) : null);
        setSelectedBankAccountId((prev) => {
          if (depBank) return String(depBank.id);
          if (activeOnly.some((a) => a.id === prev)) return prev;
          const def = activeOnly.find((a) => a.isDefault) || activeOnly[0];
          return def ? def.id : activeOnly[0].id;
        });
      }
    });
    setPendingActionPdc(pdc);
    setPendingAction(action);
    setCancelReason("");
    setDepositSlipNo("");
    setDepositDate(new Date().toISOString().split("T")[0]);
    setGlConfirmOpen(true);
  }

  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function buildPdcHints(pdc: any): PdcContextHints {
    const rawUnit = String(pdc.unit_ref || pdc.unit_name || "").trim();
    return {
      amount: Number(pdc.amount) || undefined,
      chequeDate: pdc.cheque_date ? String(pdc.cheque_date).slice(0, 10) : undefined,
      unitCode: rawUnit && rawUnit !== "—" ? rawUnit : undefined,
      finId: pdc.fin_id != null ? Number(pdc.fin_id) : undefined,
      duplicateFinIds: Array.isArray(pdc.duplicate_fin_ids) ? pdc.duplicate_fin_ids : undefined,
      pdcsId: pdc.pdcs_id && UUID_PATTERN.test(String(pdc.pdcs_id)) ? String(pdc.pdcs_id) : undefined,
      leaseId: pdc.lease_id && UUID_PATTERN.test(String(pdc.lease_id)) ? String(pdc.lease_id) : undefined,
      status: pdc.status,
    };
  }

  function syncLocalRenewalPdcStatus(_pdc: any, _nextSharedStatus: string, _bankName?: string) {
    // PDC status is stored strictly in DB (fin_pdc_register & pdcs).
  }

  // ── Execute Confirmed Action & Persist to DB ────────────────────────────────
  const actionInFlightRef = useRef(false);
  async function executeConfirmedAction() {
    if (!pendingActionPdc || !pendingAction) return;
    // A double-click on Confirm must run the action once, not twice.
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    try {
      await executeConfirmedActionOnce();
    } finally {
      actionInFlightRef.current = false;
    }
  }
  async function executeConfirmedActionOnce() {
    if (!pendingActionPdc || !pendingAction) return;
    const pdc = pendingActionPdc;
    const action = pendingAction;
    const id = pdc.id;
    const amt = Number(pdc.amount) || 0;
    const chqNo = pdc.cheque_number || id;
    const todayStr = new Date().toISOString().split("T")[0];
    const config = getActionConfig(action, chqNo, pdc.tenant_name || "Tenant", amt);
    const hints = buildPdcHints(pdc);

    const prevPdcs = pdcs;
    const prevSharedPdcs = sharedPdcs;

    // 1. Optimistically update UI local state & shared context strictly for the target PDC
    setPdcs(prev => prev.map(p =>
      (String(p.id) === String(id))
        ? { ...p, status: config.newStatus }
        : p
    ));

    setSharedPdcs(prev => prev.map(p =>
      (String(p.id) === String(id) || (pdc.fin_id != null && String(p.id) === `fin-${pdc.fin_id}`))
        ? { ...p, status: config.newSharedStatus }
        : p
    ));

    setGlConfirmOpen(false);
    setPendingActionPdc(null);
    setPendingAction(null);
    setActionLoading(true);

    try {
      // 2. Persist status and GL double entries directly to DB Database
      const chosenBank = bankAccounts.find((b) => b.id === selectedBankAccountId) || bankAccounts[0];
      const existingBankLabel = pdc.bank_name || pdc.bank || chosenBank?.accountTitle;

      if (action === "deposit") {
        await depositPdc(id, String(chqNo), {
          ...hints,
          bankAccountId: chosenBank?.id,
          bankAccountName: chosenBank?.accountTitle,
          bankAccountCode: chosenBank?.glCode,
          depositDate: depositDate || todayStr,
          depositSlipNo: depositSlipNo,
        });
      } else if (action === "clear") {
        await clearPdc(id, String(chqNo), {
          ...hints,
          bankAccountId: chosenBank?.id,
          bankAccountName: chosenBank?.accountTitle || existingBankLabel,
          bankAccountCode: chosenBank?.glCode,
          depositDate: depositDate || todayStr,
          // The date the bank cleared the cheque (can be back-dated to match the bank statement).
          clearedDate: depositDate || todayStr,
        });
      } else if (action === "cancel") {
        await cancelPdc(id, String(chqNo), cancelReason || "Cancelled by Finance Officer", { ...hints, cancelDate: depositDate || todayStr });
      } else {
        const wasDepositedOrCleared = (pdc.status || "").toLowerCase() === "deposited" || (pdc.status || "").toLowerCase() === "cleared";
        if (wasDepositedOrCleared) {
          const bankInfo = resolvePdcBankGl(existingBankLabel || chosenBank?.glCode);
          await bouncePdc(id, String(chqNo), cancelReason || "Cheque Dishonoured / Bounced by Bank", {
            ...hints,
            bankAccountId: chosenBank?.id,
            bankAccountName: chosenBank?.accountTitle || existingBankLabel || bankInfo.glName,
            bankAccountCode: chosenBank?.glCode || bankInfo.glCode,
            returnDate: depositDate || todayStr,
          });
        } else {
          await returnPdc(id, String(chqNo), { ...hints, returnDate: depositDate || todayStr });
        }
      }

      // 3. Immediately reflect in local FinanceStore vouchers so General Ledger updates without waiting for network/socket
      const tenant = pdc.tenant_name || "Tenant";
      const unit = pdc.unit_ref || "Unit";
      const prop = pdc.property_name || "Property";

      if (action === "deposit") {
        // Leg 1: Bank deposit (Dr Bank / Cr Rent PDC In Hand)
        addVoucher({
          voucher_no: depositSlipNo ? `VCH-DEP-${depositSlipNo}` : `VCH-DEP-${id}`,
          voucher_type: "Receipt Voucher",
          date: depositDate || todayStr,
          name: `PDC Deposited to ${chosenBank?.accountTitle || 'Commercial Bank of Qatar (CBQ)'} – ${chqNo} (${tenant} - ${unit})`,
          debit: chosenBank?.accountTitle || "Commercial Bank of Qatar (CBQ)",
          debit_code: chosenBank?.glCode || "12000001",
          credit: "Rent PDC In Hand",
          credit_code: "12900001",
          amount: amt,
          method: "Cheque Deposit",
          property_name: prop,
          unit_ref: unit,
          tenant_name: tenant,
        }, { skipDbPersist: true });

        // Leg 2: Offsetting Customer PDC Liability against Tenant Rent Receivable upon Bank Deposit
        addVoucher({
          voucher_no: depositSlipNo ? `VCH-DEP-CLR-${depositSlipNo}` : `VCH-DEP-CLR-${id}`,
          voucher_type: "Journal Voucher",
          date: depositDate || todayStr,
          name: `Customer PDC Liability & Tenant Receivables Settled on Bank Deposit – ${chqNo} (${tenant} - ${unit})`,
          debit: "Customer PDC Liability",
          debit_code: "21400001",
          credit: "Tenant Rent Receivable",
          credit_code: "12413001",
          amount: amt,
          method: "Cheque Deposit Settlement",
          property_name: prop,
          unit_ref: unit,
          tenant_name: tenant,
        }, { skipDbPersist: true });
      } else if (action === "clear") {
        // If the cheque was still "In Hand", clearPdc auto-runs deposit first.
        // Mirror both GL legs in FinanceStore so reports update immediately.
        const wasInHand = (pdc.status || "").toLowerCase() === "in hand" || (pdc.status || "") === "In Hand";
        const bankInfo = resolvePdcBankGl(existingBankLabel || chosenBank?.glCode);
        if (wasInHand) {
          addVoucher({
            voucher_no: `VCH-DEP-${chqNo}`,
            voucher_type: "Receipt Voucher",
            date: todayStr,
            name: `PDC Deposited to ${bankInfo.glName} (auto) – ${chqNo} (${tenant} - ${unit})`,
            debit: bankInfo.glName,
            debit_code: bankInfo.glCode,
            credit: "Rent PDC In Hand",
            credit_code: "12900001",
            amount: amt,
            method: "Cheque Deposit",
            property_name: prop,
            unit_ref: unit,
            tenant_name: tenant,
          }, { skipDbPersist: true });
        }
        addVoucher({
          voucher_no: `VCH-CLR-${chqNo}`,
          voucher_type: "Journal Voucher",
          date: todayStr,
          name: `PDC Cleared – ${chqNo} (${tenant} - ${unit})`,
          debit: "Customer PDC Liability",
          debit_code: "21400001",
          credit: "Tenant Rent Receivable",
          credit_code: "12413001",
          amount: amt,
          method: "Cheque Clearance",
          property_name: prop,
          unit_ref: unit,
          tenant_name: tenant,
        }, { skipDbPersist: true });
      } else if (action === "return") {
        const bankInfo = resolvePdcBankGl(existingBankLabel || chosenBank?.glCode);
        addVoucher({
          voucher_no: `VCH-RET-${chqNo}`,
          voucher_type: "Journal Voucher",
          date: depositDate || todayStr,
          name: `PDC Cheque Returned / Dishonoured – ${chqNo} (${tenant} - ${unit})`,
          debit: "Rent PDC In Hand",
          debit_code: "12900001",
          credit: bankInfo.glName,
          credit_code: bankInfo.glCode,
          amount: amt,
          method: "Cheque Return",
          property_name: prop,
          unit_ref: unit,
          tenant_name: tenant,
        }, { skipDbPersist: true });
        addVoucher({
          voucher_no: `VCH-RET-AR-${chqNo}`,
          voucher_type: "Journal Voucher",
          date: depositDate || todayStr,
          name: `Tenant Dues Restored on Dishonour – ${chqNo} (${tenant} - ${unit})`,
          debit: "Tenant Rent Receivable",
          debit_code: "12413001",
          credit: "Customer PDC Liability",
          credit_code: "21400001",
          amount: amt,
          method: "Cheque Return",
          property_name: prop,
          unit_ref: unit,
          tenant_name: tenant,
        }, { skipDbPersist: true });
      } else if (action === "cancel") {
        addVoucher({
          voucher_no: `VCH-CNL-${chqNo}`,
          voucher_type: "Journal Voucher",
          date: depositDate || todayStr,
          name: `PDC Cancelled – ${chqNo} (${tenant} - ${unit}) [${cancelReason}]`,
          debit: "Customer PDC Liability",
          debit_code: "21400001",
          credit: "Rent PDC In Hand",
          credit_code: "12900001",
          amount: amt,
          method: "Cancellation",
          property_name: prop,
          unit_ref: unit,
          tenant_name: tenant,
        }, { skipDbPersist: true });
      }

      syncLocalRenewalPdcStatus(
        pdc,
        config.newSharedStatus,
        action === "deposit" ? chosenBank?.accountTitle : existingBankLabel,
      );
      window.dispatchEvent(new Event("pdcs_updated"));

      toast.success(`Cheque #${chqNo} marked as ${config.newStatus}. Database & GL updated.`);
      await new Promise(r => setTimeout(r, 400));
      refreshFinanceData();
      await load(false);
    } catch (e: any) {
      setPdcs(prevPdcs);
      setSharedPdcs(() => prevSharedPdcs);
      toast.error(e.message || "Action failed. Database status was not updated.");
    } finally {
      setActionLoading(false);
    }
  }

  // ── Open Cash Replacement Confirmation Modal ──────────────────────────────
  function openCashModal(pdc: any) {
    const original = Number(pdc.amount || 0);
    const paid = Number(pdc.paid_amount || 0);
    const remaining = Math.max(0, original - paid);

    setCashPdc(pdc);
    setCashStep(1);
    setCashAmount(String(remaining > 0 ? remaining : original));
    setCashReceiptDate(new Date().toISOString().split("T")[0]);
    setCashNotes("");
    setCashCollectorName("");
    setCashCollectorId("");
    setCashModalOpen(true);
  }

  // ── View Receipt or Multi-Receipt History ──────────────────────────────────
  function handleViewReceipt(pdc: any) {
    const chqNo = String(pdc.cheque_number || pdc.id);
    const history = receiptHistory[chqNo] || [];

    // If there is recorded partial/cash payment history, open the multi-receipt viewer
    if (history.length > 0 || pdc.status === "Partial Cash" || (pdc.paid_amount && pdc.paid_amount > 0)) {
      setReceiptHistoryPdc(pdc);
      setReceiptHistoryIndex(Math.max(0, history.length - 1));
      setReceiptHistoryOpen(true);
      return;
    }

    // Otherwise generate and display the standard single receipt for this PDC
    const receipt: TenantReceiptDetails = {
      receiptNo: `REC-PDC-${chqNo}`,
      acknowledgementNo: `ACK-${chqNo}`,
      date: pdc.cheque_date || new Date().toISOString().split("T")[0],
      tenantName: pdc.tenant_name && pdc.tenant_name !== "—" ? pdc.tenant_name : "—",
      propertyName: pdc.property_name && pdc.property_name !== "—" ? pdc.property_name : "Property",
      unitRef: pdc.unit_ref && pdc.unit_ref !== "—" ? pdc.unit_ref : "Unit",
      leaseStartDate: pdc.lease_start || pdc.cheque_date,
      leaseEndDate: pdc.lease_end || pdc.cheque_date,
      monthlyRent: Number(pdc.amount) || 0,
      totalContractRent: Number(pdc.amount) || 0,
      depositAmount: 0,
      depositMode: pdc.status === "Partial Cash" ? "Partial Cash" : pdc.status === "Replaced" ? "Cash Replacement" : "Post-Dated Cheque",
      pdcCount: 1,
      pdcs: [{
        chequeNo: chqNo,
        bank: pdc.bank_name || "Bank",
        date: pdc.cheque_date,
        amount: Number(pdc.amount) || 0,
        period: `PDC Cheque #${chqNo} (${pdc.status})`,
        tenureStart: pdc.lease_start,
        tenureEnd: pdc.lease_end,
      }],
      totalCollected: pdc.paid_amount != null && pdc.paid_amount > 0 ? Number(pdc.paid_amount) : Number(pdc.amount) || 0,
      cashierName: "Finance Department",
      notes: `PDC Record: Cheque #${chqNo} (${pdc.status}) for ${pdc.tenant_name || 'Tenant'} - Unit ${pdc.unit_ref || 'Unit'}. Amount: QAR ${Number(pdc.amount).toLocaleString()}.`,
    };

    setReceiptData(receipt);
    setReceiptOpen(true);
  }

  // ── Execute Confirmed Cash Replacement & Update DB + GL ────────────────────
  async function executeConfirmedCashReplacement() {
    if (!cashPdc) return;
    const pdc = cashPdc;
    const chqNo = pdc.cheque_number || pdc.id;
    const originalAmt = Number(pdc.amount) || 0;
    const alreadyPaid = Number(pdc.paid_amount) || 0;
    const confirmedAmt = parseFloat(cashAmount) || Math.max(0, originalAmt - alreadyPaid);
    const newPaidTotal = alreadyPaid + confirmedAmt;
    if (!cashCollectorId) {
      toast.error("Select the employee who collected the cash.");
      return;
    }
    const isFullyPaid = newPaidTotal >= originalAmt - 0.01;
    const nextStatus = isFullyPaid ? "Replaced" : "Partial Cash";
    const receiptDate = cashReceiptDate || new Date().toISOString().split("T")[0];
    const remainingAfter = Math.max(0, originalAmt - newPaidTotal);

    setCashModalOpen(false);
    setActionLoading(true);

    try {
      // 1. Persist to DB using cashDepositInPlaceOfPdc (posts double entry and cancels cheque custody)
      const { collectorSaved } = await cashDepositInPlaceOfPdc(
        pdc.id,
        String(chqNo),
        confirmedAmt,
        cashNotes,
        receiptDate,
        cashCollectorName,
        { ...buildPdcHints(pdc), collectorEmployeeId: cashCollectorId },
      );
      if (!collectorSaved) {
        toast.warning(`Cash was recorded, but ${cashCollectorName || "the collector"} could not be saved on the voucher, so it will not show in their Cash Collection Statement.`);
      }
      syncLocalRenewalPdcStatus(pdc, isFullyPaid ? "replaced" : "partial_cash");
      window.dispatchEvent(new Event("pdcs_updated"));

      // 2. Update local state and shared context strictly for the target PDC
      setPdcs(prev => prev.map(p =>
        (String(p.id) === String(pdc.id))
          ? { ...p, status: nextStatus, paid_amount: newPaidTotal }
          : p
      ));

      setSharedPdcs(prev => prev.map(p =>
        (String(p.id) === String(pdc.id))
          ? { ...p, status: isFullyPaid ? "replaced" : "partial_cash" as any, paid_amount: newPaidTotal }
          : p
      ));

      // Update Sub-Ledger: Cash Book entry
      addCashBookEntry({
        date: receiptDate,
        voucher: `CSH-CHQ-${chqNo}`,
        description: `Cash Rent ${isFullyPaid ? "Settlement" : "Partial Payment"} (Cheque #${chqNo} - ${pdc.tenant_name || "Tenant"})`,
        type: "in",
        amount: confirmedAmt,
      });

      // Update Finance vouchers in store (DB already posted via cashDepositInPlaceOfPdc)
      addVoucher({
        voucher_no: `VCH-CSH-${chqNo}`,
        voucher_type: "Receipt Voucher",
        date: receiptDate,
        name: `Cash Collected in Place of PDC – ${chqNo} (${pdc.tenant_name || "Tenant"} - ${pdc.unit_ref || "Unit"})`,
        debit: "Cash In Hand",
        debit_code: "12100001",
        credit: "Tenant Rent Receivable",
        credit_code: "12413001",
        amount: confirmedAmt,
        method: "Cash",
        property_name: pdc.property_name || "Property",
        unit_ref: pdc.unit_ref || "Unit",
        tenant_name: pdc.tenant_name || "Tenant",
      }, { skipDbPersist: true });

      addVoucher({
        voucher_no: `VCH-CSH-RET-${chqNo}`,
        voucher_type: "Journal Voucher",
        date: receiptDate,
        name: `PDC Cancelled / Returned on Cash Settlement – ${chqNo} (${pdc.tenant_name || "Tenant"} - ${pdc.unit_ref || "Unit"})`,
        debit: "Customer PDC Liability",
        debit_code: "21400001",
        credit: "PDC In Hand",
        credit_code: "12900001",
        amount: confirmedAmt,
        method: "Cash Settlement",
        property_name: pdc.property_name || "Property",
        unit_ref: pdc.unit_ref || "Unit",
        tenant_name: pdc.tenant_name || "Tenant",
      }, { skipDbPersist: true });

      // NOTE: Per accounting policy, cash received in replacement of a cancelled cheque
      // stays in Cash In Hand (GL 12100001) and is NOT automatically debited to CBQ Bank.
      // It will be deposited to the bank together with other cash on the actual deposit date.

      // 4. Generate Official Receipt with Installment Numbering
      const existingHistory = receiptHistory[chqNo] || [];
      const installmentNum = existingHistory.length + 1;
      const receiptNum = `CASH-${chqNo}-INS${installmentNum}`;

      const receipt: TenantReceiptDetails = {
        receiptNo: receiptNum,
        acknowledgementNo: `ACK-CASH-${chqNo}-${installmentNum}`,
        date: receiptDate,
        tenantName: pdc.tenant_name && pdc.tenant_name !== "—" ? pdc.tenant_name : "—",
        propertyName: pdc.property_name && pdc.property_name !== "—" ? pdc.property_name : "Property",
        unitRef: pdc.unit_ref && pdc.unit_ref !== "—" ? pdc.unit_ref : "Unit",
        leaseStartDate: pdc.lease_start || receiptDate,
        leaseEndDate: pdc.lease_end || receiptDate,
        monthlyRent: confirmedAmt,
        totalContractRent: originalAmt,
        depositAmount: 0,
        depositMode: isFullyPaid
          ? (installmentNum > 1 ? `Final Cash Settlement (Instalment #${installmentNum})` : "Full Cash Settlement")
          : `Partial Cash (Instalment #${installmentNum})`,
        pdcCount: 1,
        pdcs: [{
          chequeNo: String(chqNo),
          bank: pdc.bank_name || "Cash Replacement",
          date: pdc.cheque_date,
          amount: confirmedAmt,
          period: isFullyPaid
            ? `Final Cash Settlement (Instalment #${installmentNum}) of Cheque #${chqNo}`
            : `Cash Instalment #${installmentNum}: QAR ${confirmedAmt.toLocaleString()} (Total Paid: QAR ${newPaidTotal.toLocaleString()} / Remaining: QAR ${remainingAfter.toLocaleString()})`,
          tenureStart: pdc.lease_start || receiptDate,
          tenureEnd: pdc.lease_end || receiptDate
        }],
        totalCollected: confirmedAmt,
        cashierName: cashCollectorName || "Finance Department",
        notes: `CASH IN LIEU OF CHEQUE (Instalment #${installmentNum}): Received QAR ${confirmedAmt.toLocaleString()} in cash for Cheque #${chqNo}. Total Paid So Far: QAR ${newPaidTotal.toLocaleString()} | Remaining Balance Due: QAR ${remainingAfter.toLocaleString()}.${cashNotes ? ` Remarks: ${cashNotes}` : ''}`,
      };

      // Append receipt to persistent history for this PDC
      setReceiptHistory(prev => {
        const key = String(chqNo);
        const existing = prev[key] || [];
        const next = { ...prev, [key]: [...existing, receipt] };
        saveReceiptHistory(next);
        return next;
      });

      // Update multi-receipt viewer target and open receipt view
      setReceiptHistoryPdc({ ...pdc, status: nextStatus, paid_amount: newPaidTotal });
      setReceiptHistoryIndex(installmentNum - 1);
      setReceiptData(receipt);
      setReceiptHistoryOpen(true);

      toast.success(
        isFullyPaid
          ? `Cheque #${chqNo} fully settled in cash (QAR ${confirmedAmt.toLocaleString()}). Receipt #${receiptNum} generated.`
          : `Partial cash payment of QAR ${confirmedAmt.toLocaleString()} recorded for Cheque #${chqNo}. Receipt #${receiptNum} generated. Remaining due: QAR ${remainingAfter.toLocaleString()}.`
      );
      await new Promise(r => setTimeout(r, 400));
      refreshFinanceData();
      await load(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to process cash replacement.");
    } finally {
      setActionLoading(false);
      setCashPdc(null);
    }
  }

  // ── Open Bank Transfer Modal ──────────────────────────────────────────────
  function openBankTransferModal(pdc: any) {
    const original = Number(pdc.amount || 0);
    const paid = Number(pdc.paid_amount || 0);
    const remaining = Math.max(0, original - paid);

    setBankTransferPdc(pdc);
    setBankTransferStep(1);
    setBankTransferAmount(String(remaining > 0 ? remaining : original));
    setBankTransferDate(new Date().toISOString().split("T")[0]);
    setBankTransferRef("");
    setBankTransferRemittingBank(pdc.bank_name && pdc.bank_name !== "—" ? pdc.bank_name : "");
    setBankTransferNotes("");

    // Choose default active bank account
    const active = bankAccounts.length > 0 ? bankAccounts : DEFAULT_COMPANY_BANK_ACCOUNTS;
    const def = active.find((a: CompanyBankAccount) => a.isDefault) || active[0];
    setBankTransferBankAccountId(def ? def.id : "7");

    setBankTransferModalOpen(true);
  }

  // ── Bank Account Management (Add / Update) ───────────────────────────────
  function openEditBankDetails(bankId?: string) {
    const targetId = bankId || bankTransferBankAccountId;
    const target = (bankAccounts || []).find(b => b.id === targetId) || (DEFAULT_COMPANY_BANK_ACCOUNTS.find(b => b.id === targetId) || DEFAULT_COMPANY_BANK_ACCOUNTS[0]);
    setBankForm({
      id: target.id,
      bankName: target.bankName,
      accountTitle: target.accountTitle,
      accountNumber: target.accountNumber,
      iban: target.iban,
      glCode: target.glCode,
      glName: target.glName,
      currency: target.currency || "QAR",
      branch: target.branch || "",
      swiftCode: target.swiftCode || "",
      status: target.status || "Active",
    });
    setBankEditMode("edit");
    setManageBankModalOpen(true);
  }

  function openAddNewBank() {
    const newIdx = (bankAccounts?.length || 5) + 1;
    setBankForm({
      id: `bank-custom-${Date.now()}`,
      bankName: "",
      accountTitle: "",
      accountNumber: "",
      iban: "",
      glCode: `1200000${newIdx}`,
      glName: "",
      currency: "QAR",
      branch: "",
      swiftCode: "",
      status: "Active",
    });
    setBankEditMode("add");
    setManageBankModalOpen(true);
  }

  async function handleSaveBankDetails() {
    if (!bankForm.bankName.trim()) {
      toast.error("Please enter the Bank Name.");
      return;
    }
    if (!bankForm.accountNumber.trim()) {
      toast.error("Please enter the Account Number.");
      return;
    }
    if (!bankForm.glCode.trim()) {
      toast.error("Please provide a General Ledger Account Code.");
      return;
    }

    const payload: CompanyBankAccount = {
      ...bankForm,
      accountTitle: bankForm.accountTitle.trim() || `${bankForm.bankName} Operating Account`,
      glName: bankForm.glName.trim() || bankForm.accountTitle.trim() || bankForm.bankName,
      iban: bankForm.iban.trim() || bankForm.accountNumber.trim(),
    };

    try {
      const updatedList = await saveCompanyBankAccount(payload);
      setBankAccounts(updatedList.filter(a => a.status !== "Inactive" && a.status !== "inactive"));
      setBankTransferBankAccountId(payload.id);
      setSelectedBankAccountId(payload.id);
      setManageBankModalOpen(false);
      toast.success(
        bankEditMode === "add"
          ? `Bank Account ${payload.bankName} added and linked to GL Code ${payload.glCode}.`
          : `Bank details for ${payload.bankName} updated successfully in GL mappings.`
      );
    } catch (e: any) {
      toast.error(e.message || "Failed to save bank details.");
    }
  }

  // ── Execute Confirmed Bank Transfer Settlement ───────────────────────────
  async function executeConfirmedBankTransfer() {
    if (!bankTransferPdc) return;
    const pdc = bankTransferPdc;
    const chqNo = pdc.cheque_number || pdc.id;
    const originalAmt = Number(pdc.amount) || 0;
    const alreadyPaid = Number(pdc.paid_amount) || 0;
    const confirmedAmt = parseFloat(bankTransferAmount) || Math.max(0, originalAmt - alreadyPaid);
    const newPaidTotal = alreadyPaid + confirmedAmt;
    const isFullyPaid = newPaidTotal >= originalAmt - 0.01;
    const nextStatus = isFullyPaid ? "Replaced" : "Partial Cash";
    const receiptDate = bankTransferDate || new Date().toISOString().split("T")[0];
    const remainingAfter = Math.max(0, originalAmt - newPaidTotal);

    // Selected Receiving Bank
    const chosenBank = (bankAccounts || []).find(b => b.id === bankTransferBankAccountId) || (DEFAULT_COMPANY_BANK_ACCOUNTS.find(b => b.id === bankTransferBankAccountId) || DEFAULT_COMPANY_BANK_ACCOUNTS[0]);

    setBankTransferModalOpen(false);
    setActionLoading(true);

    try {
      // 1. Persist to DB using bankTransferInPlaceOfPdc
      await bankTransferInPlaceOfPdc(
        pdc.id,
        String(chqNo),
        confirmedAmt,
        bankTransferNotes,
        receiptDate,
        {
          bankAccountId: chosenBank.id,
          bankName: chosenBank.bankName,
          accountTitle: chosenBank.accountTitle,
          accountNumber: chosenBank.accountNumber,
          iban: chosenBank.iban,
          glCode: chosenBank.glCode,
          glName: chosenBank.glName,
          transferRef: bankTransferRef,
          remittingBank: bankTransferRemittingBank,
        },
        buildPdcHints(pdc),
      );
      syncLocalRenewalPdcStatus(pdc, isFullyPaid ? "replaced" : "partial_cash", chosenBank.bankName);
      window.dispatchEvent(new Event("pdcs_updated"));

      // 2. Update local state strictly for target PDC
      setPdcs(prev => prev.map(p =>
        (String(p.id) === String(pdc.id))
          ? { ...p, status: nextStatus, paid_amount: newPaidTotal, payment_method: "Bank Transfer" }
          : p
      ));

      setSharedPdcs(prev => prev.map(p =>
        (String(p.id) === String(pdc.id))
          ? { ...p, status: isFullyPaid ? "replaced" : "partial_cash" as any, paid_amount: newPaidTotal }
          : p
      ));

      // 3. Post double-entry vouchers to General Ledger (useFinanceStore)
      // Leg 1: Receipt Voucher (Debit: Receiving Bank Account / Credit: Tenant Rent Receivable)
      addVoucher({
        voucher_no: `VCH-TRF-${chqNo}`,
        voucher_type: "Receipt Voucher",
        date: receiptDate,
        name: `Bank Transfer Received in Place of PDC – ${chqNo} (${pdc.tenant_name || "Tenant"} - ${pdc.unit_ref || "Unit"}) [Ref: ${bankTransferRef || 'Direct Wire'}]`,
        debit: chosenBank.accountTitle,
        debit_code: chosenBank.glCode,
        credit: "Tenant Rent Receivable",
        credit_code: "12413001",
        amount: confirmedAmt,
        method: "Bank Transfer",
        property_name: pdc.property_name || "Property",
        unit_ref: pdc.unit_ref || "Unit",
        tenant_name: pdc.tenant_name || "Tenant",
      }, { skipDbPersist: true });

      // Leg 2: Journal Voucher (Debit: Customer PDC Liability / Credit: PDC In Hand)
      addVoucher({
        voucher_no: `VCH-TRF-CNL-${chqNo}`,
        voucher_type: "Journal Voucher",
        date: receiptDate,
        name: `PDC Cancelled / Returned on Bank Transfer Settlement – ${chqNo} (${pdc.tenant_name || "Tenant"} - ${pdc.unit_ref || "Unit"})`,
        debit: "Customer PDC Liability",
        debit_code: "21400001",
        credit: "PDC In Hand",
        credit_code: "12900001",
        amount: confirmedAmt,
        method: "Bank Transfer Settlement",
        property_name: pdc.property_name || "Property",
        unit_ref: pdc.unit_ref || "Unit",
        tenant_name: pdc.tenant_name || "Tenant",
      }, { skipDbPersist: true });

      // 4. Generate Official Bank Transfer Receipt
      const existingHistory = receiptHistory[String(chqNo)] || [];
      const installmentNum = existingHistory.length + 1;
      const receiptNum = `TRF-${chqNo}-INS${installmentNum}`;

      const receipt: TenantReceiptDetails = {
        receiptNo: receiptNum,
        acknowledgementNo: `ACK-TRF-${chqNo}-${installmentNum}`,
        date: receiptDate,
        tenantName: pdc.tenant_name && pdc.tenant_name !== "—" ? pdc.tenant_name : "—",
        propertyName: pdc.property_name && pdc.property_name !== "—" ? pdc.property_name : "Property",
        unitRef: pdc.unit_ref && pdc.unit_ref !== "—" ? pdc.unit_ref : "Unit",
        leaseStartDate: pdc.lease_start || receiptDate,
        leaseEndDate: pdc.lease_end || receiptDate,
        monthlyRent: Number(pdc.amount) || 0,
        totalContractRent: Number(pdc.amount) || 0,
        depositAmount: 0,
        depositMode: "Bank Transfer",
        pdcCount: 1,
        pdcs: [{
          chequeNo: String(chqNo),
          bank: chosenBank.bankName,
          date: receiptDate,
          amount: confirmedAmt,
          period: isFullyPaid
            ? `PDC Cheque #${chqNo} Settled via Bank Transfer (Ref: ${bankTransferRef || 'Direct Wire'})`
            : `Bank Transfer Instalment #${installmentNum}: QAR ${confirmedAmt.toLocaleString()} (Paid: QAR ${newPaidTotal.toLocaleString()} / Remaining: QAR ${remainingAfter.toLocaleString()})`,
          tenureStart: pdc.lease_start || receiptDate,
          tenureEnd: pdc.lease_end || receiptDate,
        }],
        totalCollected: confirmedAmt,
        cashierName: "Finance Department",
        notes: `BANK TRANSFER IN LIEU OF CHEQUE: Received QAR ${confirmedAmt.toLocaleString()} via electronic bank transfer into ${chosenBank.accountTitle} (${chosenBank.bankName}) A/C: ${chosenBank.accountNumber}, IBAN: ${chosenBank.iban}.${bankTransferRemittingBank ? ` Drawn on ${bankTransferRemittingBank}.` : ''}${bankTransferRef ? ` Wire Ref / Transaction No: ${bankTransferRef}.` : ''} Cheque #${chqNo} cancelled.${bankTransferNotes ? ` Remarks: ${bankTransferNotes}` : ''}`,
      };

      setReceiptHistory(prev => {
        const key = String(chqNo);
        const existing = prev[key] || [];
        const next = { ...prev, [key]: [...existing, receipt] };
        saveReceiptHistory(next);
        return next;
      });

      setReceiptHistoryPdc({ ...pdc, status: nextStatus, paid_amount: newPaidTotal });
      setReceiptHistoryIndex(installmentNum - 1);
      setReceiptData(receipt);
      setReceiptHistoryOpen(true);

      toast.success(
        isFullyPaid
          ? `Cheque #${chqNo} settled via Bank Transfer (QAR ${confirmedAmt.toLocaleString()}). Cheque cancelled and GL updated.`
          : `Partial bank transfer of QAR ${confirmedAmt.toLocaleString()} recorded for Cheque #${chqNo}. Remaining: QAR ${remainingAfter.toLocaleString()}.`
      );

      await new Promise(r => setTimeout(r, 400));
      refreshFinanceData();
      await load(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to process bank transfer settlement.");
    } finally {
      setActionLoading(false);
      setBankTransferPdc(null);
    }
  }

  // ── Helper to Auto-Generate Batch PDC Rows ────────────────────────────────
  function handleGeneratePdcSchedule() {
    const count = parseInt(genCount) || 12;
    const startNum = parseInt(genStartNo) || 1;
    const lease = leases.find(l => l.id === selectedLeaseId);
    const rentAmt = String(lease?.monthlyRent || "6500");
    const defaultBank = "Qatar National Bank (QNB)";
    // The first maturity date is the start; each following cheque is one month later. The user can still override any row.
    const maturityDateStr = genStartDate ? String(genStartDate).slice(0, 10) : new Date().toISOString().split("T")[0];
    // One cheque per month: the n-th cheque matures n months after the first (same day of month, clamped to month end).
    const monthlyDate = (baseYmd: string, n: number) => {
      const [y, m, d] = baseYmd.split("-").map(Number);
      const target = new Date(Date.UTC(y, (m - 1) + n, 1));
      const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      target.setUTCDate(Math.min(d || 1, lastDay));
      return target.toISOString().slice(0, 10);
    };
    const contractStartStr = lease?.startDate || maturityDateStr;
    const contractEndStr = lease?.endDate || maturityDateStr;
    const tenurePeriodStr = `${contractStartStr} to ${contractEndStr}`;

    const newRows: AddPdcRow[] = [];
    for (let i = 0; i < count; i++) {
      const chqNum = `${genPrefix || "PDC-"}${String(startNum + i).padStart(3, "0")}`;
      newRows.push({
        id: String(i + 1),
        chequeNo: chqNum,
        bank: defaultBank,
        chequeDate: monthlyDate(maturityDateStr, i),
        period: tenurePeriodStr,
        amount: rentAmt,
      });
    }
    setAddPdcRows(newRows);
    toast.success(`Generated ${count} Post-Dated Cheque schedule rows.`);
  }

  // ── Add PDC to Database & GL Handler ───────────────────────────────────────
  async function handleAddPdc() {
    if (!selectedLeaseId) {
      toast.error("Please select a Lease / Tenant Agreement.");
      return;
    }
    const lease = leases.find(l => l.id === selectedLeaseId);
    if (!lease) {
      toast.error("Selected lease could not be found.");
      return;
    }

    if (collectionType !== "PDC") {
      const amount = parseFloat(otherCollectionAmount);
      if (!amount || amount <= 0) {
        toast.error("Enter a valid collection amount.");
        return;
      }
      setAddPdcLoading(true);
      try {
        const customerId = (lease as any).customerId || "00000000-0000-0000-0000-000000000003";
        const propertyId = (lease as any).propertyId || "00000000-0000-0000-0000-000000000001";
        const unitId = (lease as any).unitId || "00000000-0000-0000-0000-000000000002";

        const isDirectTransfer =
          collectionType === "Direct Bank Transfer" ||
          collectionType === "Direct Security Deposit Transfer" ||
          collectionType === "Direct Kahramaa Deposit Transfer";
        const isSecurityDep = collectionType === "Direct Security Deposit Transfer";
        const isKahramaaDep = collectionType === "Direct Kahramaa Deposit Transfer";

        const targetBank = bankAccounts.find(b => b.accountNumber === directBankTransferAccount) || bankAccounts[0] || {
          accountTitle: "Bank Operating Account",
          glCode: "12000001",
          bankName: "Bank",
          accountNumber: "",
        };

        const debitAcc = isDirectTransfer ? targetBank.accountTitle : "Cash in Hand / Cashier Desk";
        const debitCode = isDirectTransfer ? (targetBank.glCode || "12000001") : "12100001";
        const creditAcc = isSecurityDep
          ? "Tenant Security Deposits Held"
          : isKahramaaDep
          ? "Kahramaa / Utility Deposit Liability"
          : "Customer / Tenant Receivables";
        const creditCode = isSecurityDep ? "21500001" : isKahramaaDep ? "21100" : "12413001";

        const refNo = isDirectTransfer 
          ? (directBankTransferRef.trim() || `WIRE-${Date.now().toString().slice(-6)}`) 
          : (otherCollectionDescription.trim() || `COL-${Date.now().toString().slice(-6)}`);

        await collectSecurityDeposit({
          amount,
          tenant_id: customerId,
          property_id: propertyId,
          unit_id: unitId,
          lease_id: lease.id,
          mode: isDirectTransfer ? "Bank" : "Cash",
          depositType: isSecurityDep ? "SECURITY" : isKahramaaDep ? "KAHRAMAA" : "SERVICE_FEE",
          ref: refNo,
          unit_name: lease.unit,
        });

        const vchNo = isSecurityDep
          ? `VCH-SD-WIRE-${Date.now().toString().slice(-6)}`
          : isKahramaaDep
          ? `VCH-SD-KAH-${Date.now().toString().slice(-6)}`
          : isDirectTransfer
          ? `RV-WIRE-${Date.now().toString().slice(-6)}`
          : `VCH-CASH-${Date.now().toString().slice(-6)}`;

        const vchDesc = isSecurityDep
          ? `Security Deposit Direct Bank Transfer - ${lease.tenantName} (${lease.unit})`
          : isKahramaaDep
          ? `Kahramaa Deposit Direct Bank Transfer - ${lease.tenantName} (${lease.unit})`
          : isDirectTransfer
          ? `Direct Bank Transfer (Rent) - ${lease.tenantName} (${lease.unit})`
          : `${collectionType} - ${lease.tenantName}`;

        addVoucher({
          voucher_no: vchNo,
          voucher_type: "Receipt Voucher",
          date: isDirectTransfer ? directBankTransferDate : new Date().toISOString().split("T")[0],
          name: vchDesc,
          debit: debitAcc,
          debit_code: debitCode,
          credit: creditAcc,
          credit_code: creditCode,
          account_code: isSecurityDep || isKahramaaDep ? "21500001" : "12413001",
          amount,
          method: isDirectTransfer ? "Bank Wire / Online Transfer" : "Cashier Collection",
          payment_mode: isDirectTransfer ? "Bank Transfer" : "Cash",
          property_name: lease.property,
          unit_ref: lease.unit,
          tenant_name: lease.tenantName,
          reference_number: refNo,
        }, { skipDbPersist: true }); // collectSecurityDeposit above already booked it to the unit's accounts

        // Generate official payment receipt
        setReceiptData({
          receiptNo: `OR-${Date.now().toString().slice(-6)}`,
          date: isDirectTransfer ? directBankTransferDate : new Date().toISOString().split("T")[0],
          tenantName: lease.tenantName || "—",
          propertyName: lease.property || "Property",
          unitRef: lease.unit || "Unit",
          leaseStartDate: lease.startDate || new Date().toISOString().split("T")[0],
          leaseEndDate: lease.endDate || new Date().toISOString().split("T")[0],
          monthlyRent: Number(lease.monthlyRent) || amount,
          totalContractRent: Number(lease.monthlyRent ? lease.monthlyRent * 12 : amount),
          depositAmount: isSecurityDep || isKahramaaDep ? amount : 0,
          depositMode: isDirectTransfer ? "Bank Transfer" : "Cash",
          totalCollected: amount,
          pdcCount: 1,
          pdcs: [{
            chequeNo: isDirectTransfer ? refNo : `CASH-${Date.now().toString().slice(-4)}`,
            bank: isDirectTransfer ? `${targetBank.bankName} (${targetBank.accountNumber})` : "Cash Desk",
            date: isDirectTransfer ? directBankTransferDate : new Date().toISOString().split("T")[0],
            amount,
            period: isSecurityDep
              ? `Direct Security Deposit Transfer (Ref: ${refNo})`
              : isKahramaaDep
              ? `Direct Kahramaa Deposit Transfer (Ref: ${refNo})`
              : isDirectTransfer
              ? `Direct Bank Transfer (Wire Ref: ${refNo})`
              : (otherCollectionDescription.trim() || "Tenant Collection"),
          }],
        });
        setReceiptOpen(true);

        setAddPdcOpen(false);
        setOtherCollectionAmount("");
        setOtherCollectionDescription("");
        setDirectBankTransferRef("");
        toast.success(isDirectTransfer 
          ? `${collectionType} of QAR ${amount.toLocaleString()} recorded into ${targetBank.accountTitle} (Dr ${debitCode} / Cr ${creditCode}) for ${lease.tenantName}.`
          : `${collectionType} of QAR ${amount.toLocaleString()} collected for ${lease.tenantName}.`
        );
      } catch (error: any) {
        toast.error(error.message || "Collection failed.");
      } finally {
        setAddPdcLoading(false);
      }
      return;
    }

    if (addPdcRows.length === 0) {
      toast.error("Please add at least one Cheque row.");
      return;
    }
    for (let i = 0; i < addPdcRows.length; i++) {
      const r = addPdcRows[i];
      if (!r.chequeNo || !r.chequeDate || !r.amount || parseFloat(r.amount) <= 0) {
        toast.error(`Please complete Cheque Number, Maturity Date and Amount on row #${i + 1}.`);
        return;
      }
    }

    const prop = lease?.property || "—";
    const unit = lease?.unit || "Unit";
    const tenant = lease?.tenantName || "—";

    setAddPdcLoading(true);
    try {
      // 1. Resolve authoritative UUID context from the lease record, falling back to units table when needed.
      const leaseLookup = selectedLeaseId
        ? (UUID_PATTERN.test(String(selectedLeaseId))
          ? db.from("leases").select("id, customer_id, property_id, unit_id").eq("id", String(selectedLeaseId)).maybeSingle()
          : db.from("leases").select("id, customer_id, property_id, unit_id").eq("lease_number", String(selectedLeaseId)).maybeSingle())
        : Promise.resolve({ data: null, error: null } as any);
      const [{ data: leaseRow }, { data: unitRow }, { data: finBankAccounts }] = await Promise.all([
        leaseLookup,
        unit && unit !== "Unit"
          ? findUnitByName(unit, { propertyName: prop }).then((u) => ({ data: u, error: null } as any))
          : Promise.resolve({ data: null, error: null } as any),
        db.from("fin_bank_accounts").select("id, account_title, bank_id"),
      ]);

      const resolveBankAccountId = (bankLabel: string): number | undefined => {
        const q = (bankLabel || "").toLowerCase();
        const match = (finBankAccounts || []).find((ba: any) => {
          const title = String(ba.account_title || "").toLowerCase();
          if (title && (q === title || q.includes(title) || title.includes(q))) return true;
          if ((q.includes("cbq") || q.includes("commercial bank")) && title.includes("cbq")) return true;
          if (q.includes("dukhan") && title.includes("dukhan")) return true;
          if (q.includes("oryx") && title.includes("oryx")) return true;
          return false;
        });
        return match?.id != null ? Number(match.id) : undefined;
      };

      const customerId = leaseRow?.customer_id || (lease as any)?.customerId || "00000000-0000-0000-0000-000000000003";
      const propertyId = leaseRow?.property_id || unitRow?.property_id || (lease as any)?.propertyId || "00000000-0000-0000-0000-000000000001";
      const unitId = leaseRow?.unit_id || unitRow?.id || (lease as any)?.unitId || "00000000-0000-0000-0000-000000000002";
      const validLeaseUuid = leaseRow?.id && UUID_PATTERN.test(String(leaseRow.id)) ? String(leaseRow.id) : null;

      let totalBatchAmt = 0;
      const receiptPdcs: Array<any> = [];
      const newContextPdcs: Array<any> = [];
      const newStoredItems: Array<any> = [];

      // 2. Persist through the authoritative PDC lifecycle / posting engine for each cheque
      for (let rowIdx = 0; rowIdx < addPdcRows.length; rowIdx++) {
        const row = addPdcRows[rowIdx];
        const amt = parseFloat(row.amount) || 0;
        totalBatchAmt += amt;
        const bankLabel = row.bank || "Qatar National Bank (QNB)";
        const finBankId = resolveBankAccountId(bankLabel);

        let finRow: any = null;
        try {
          finRow = await receivePdc({
            cheque_number: row.chequeNo,
            cheque_date: row.chequeDate,
            amount: amt,
            tenant_id: String(customerId),
            property_id: String(propertyId),
            unit_id: String(unitId),
            bank_id: finBankId,
            bank_name: bankLabel,
            unitCode: unit,
            lease_id: validLeaseUuid || String(selectedLeaseId || ""),
            transaction_date: pdcTransactionDate,
            strict: true,
          });
        } catch (e: any) {
          console.warn("[receivePdc] Notice during receive:", e?.message);
        }

        // Add to Finance store vouchers for local mirror (DB already posted via receivePdc)
        addVoucher({
          voucher_no: `VCH-PDC-REC-${row.chequeNo}`,
          voucher_type: "Journal Voucher",
          date: row.chequeDate,
          name: `PDC Collected – ${row.chequeNo} (${tenant} - ${unit})`,
          debit: "PDC In Hand",
          debit_code: "12900001",
          credit: "Customer PDC Liability",
          credit_code: "21400001",
          amount: amt,
          method: "PDC",
          property_name: prop,
          unit_ref: unit,
          tenant_name: tenant,
        }, { skipDbPersist: true });

        receiptPdcs.push({
          chequeNo: row.chequeNo,
          bank: bankLabel,
          date: row.chequeDate,
          amount: amt,
          period: row.period || "Rent Instalment",
          tenureStart: row.period?.includes(" to ") ? row.period.split(" to ")[0] : row.chequeDate,
          tenureEnd: row.period?.includes(" to ") ? row.period.split(" to ")[1] : row.chequeDate,
        });

        const persistedId =
          finRow?.id != null
            ? `fin-${finRow.id}`
            : `pdc-${Date.now()}-${rowIdx}-${row.chequeNo}`;

        const sharedItem = {
          id: persistedId,
          leaseId: selectedLeaseId,
          chequeNo: row.chequeNo,
          chequeNumber: row.chequeNo,
          bank: bankLabel,
          date: row.chequeDate,
          dueDate: row.chequeDate,
          amount: amt,
          status: "received" as const,
          period: row.period,
          unit: unit,
          property: prop,
          tenantName: tenant,
        };
        newContextPdcs.push(sharedItem);
        newStoredItems.push(sharedItem);
      }

      window.dispatchEvent(new Event("pdcs_updated"));

      // Update shared context & reload authoritative DB view so UI never holds stale synthetic IDs
      setSharedPdcs(prev => [...newContextPdcs, ...prev]);
      await load(false);

      // 3. Generate Official Collection Receipt matching standard collection format
      const todayStr = new Date().toISOString().split("T")[0];
      const receipt: TenantReceiptDetails = {
        receiptNo: `REC-PDC-BATCH-${Date.now().toString().slice(-6)}`,
        acknowledgementNo: `ACK-PDC-${addPdcRows[0]?.chequeNo || 'COLLECT'}`,
        date: todayStr,
        tenantName: tenant,
        propertyName: prop,
        unitRef: unit,
        leaseStartDate: lease?.startDate || todayStr,
        leaseEndDate: lease?.endDate || todayStr,
        monthlyRent: parseFloat(addPdcRows[0]?.amount) || 0,
        totalContractRent: totalBatchAmt,
        depositAmount: 0,
        depositMode: "PDC",
        pdcCount: addPdcRows.length,
        pdcs: receiptPdcs,
        totalCollected: totalBatchAmt,
        cashierName: "Finance Department",
        notes: `PDC COLLECTION ACKNOWLEDGMENT: Received ${addPdcRows.length} Post-Dated Cheques totaling QAR ${totalBatchAmt.toLocaleString()} for ${tenant} (${prop} - ${unit}). GL Posted: DR 12900 PDC In Hand / CR 21400 Customer PDC Liability.`,
      };

      setReceiptData(receipt);
      setReceiptOpen(true);
      toast.success(`Successfully registered ${addPdcRows.length} Post-Dated Cheques (QAR ${totalBatchAmt.toLocaleString()}) & updated GLs!`);
      setAddPdcOpen(false);
      await new Promise(r => setTimeout(r, 400));
      load(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to save PDCs to database.");
    } finally {
      setAddPdcLoading(false);
    }
  }



  // ── Export to CSV ──────────────────────────────────────────────────────────
  function handleExportCsv() {
    const headers = ["Entry Date", "Cheque Date", "Cheque No", "Bank", "Property", "Unit", "Customer Name", "Amount (QAR)", "Status"];
    const rows = filteredPdcs.map(p => [
      p.entry_date || p.cheque_date,
      p.cheque_date,
      p.cheque_number,
      `"${p.bank_name || "-"}"`,
      `"${p.property_name || ""}"`,
      `"${p.unit_ref || ""}"`,
      `"${p.tenant_name || ""}"`,
      p.amount,
      p.status,
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `pdc_register_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("PDC Register exported to CSV");
  }

  // Reset all filters
  function resetFilters() {
    setSelectedProperty("all");
    setSelectedUnit("all");
    setSelectedCustomer("all");
    setSelectedMonth("all");
    setFromDate("");
    setToDate("");
    setSearchQuery("");
    setStatusFilter("all");
    setSortField("cheque_date");
    setSortAsc(false);
    setPage(1);
    toast.info("All PDC filters reset to default");
  }

  const glConfig = pendingActionPdc && pendingAction
    ? getActionConfig(pendingAction, pendingActionPdc.cheque_number || "", pendingActionPdc.tenant_name || "Tenant", Number(pendingActionPdc.amount) || 0)
    : null;

  return (
    <div className="space-y-4">
      <Card className="shadow-sm">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <Landmark className="h-5 w-5 text-primary" />
              PDC Register &amp; Management
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              Track collected cheques, filter by Property, Unit, Date, Month and Customer (Ascending order), manage bank deposits, clearances, returns, and voluntary cancellations with real-time DB persistence.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {actionLoading && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full animate-pulse">
                <Loader2 className="h-3 w-3 animate-spin text-amber-600" /> Syncing DB &amp; GL...
              </span>
            )}
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5 border-cyan-500/40 text-cyan-700 hover:bg-cyan-50"
              onClick={() => openNewCollection("Direct Bank Transfer")}
            >
              <ArrowRightLeft className="h-3.5 w-3.5" /> Direct Bank Transfer (No PDC)
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-50"
              onClick={() => openNewCollection("Direct Security Deposit Transfer")}
            >
              <Building2 className="h-3.5 w-3.5" /> Direct Deposit Transfer (SD / Kahramaa)
            </Button>
            <Button
              size="sm"
              className="h-8 text-xs gap-1.5"
              onClick={() => openNewCollection("PDC")}
            >
              <Plus className="h-3.5 w-3.5" /> Register PDC
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* ── MULTI-DIMENSIONAL FILTER BAR (Property, Unit, Customer, Month, Date) ── */}
          <div className="rounded-xl border bg-muted/25 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Multi-Dimensional Filter Bar (Ascending Order)
                </span>
              </div>
              <Button size="sm" variant="ghost" className="h-6 text-xs text-muted-foreground hover:text-primary px-2" onClick={resetFilters}>
                Reset All Filters
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
              {/* 1. Property Filter (Ascending) */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                  <Building className="h-3 w-3" /> Property
                </Label>
                <Select value={selectedProperty} onValueChange={(v) => { setSelectedProperty(v); setSelectedUnit("all"); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Properties" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Properties ({propertyOptions.length})</SelectItem>
                    {propertyOptions.map((prop) => (
                      <SelectItem key={prop} value={prop}>{prop}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 2. Unit Filter (Ascending) */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                  <Home className="h-3 w-3" /> Unit
                </Label>
                <Select value={selectedUnit} onValueChange={(v) => { setSelectedUnit(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Units" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Units ({unitOptions.length})</SelectItem>
                    {unitOptions.map((u) => (
                      <SelectItem key={u} value={u}>{u}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 3. Customer / Tenant Name Filter (Ascending) */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                  <User className="h-3 w-3" /> Customer Name
                </Label>
                <Select value={selectedCustomer} onValueChange={(v) => { setSelectedCustomer(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Customers" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Customers ({customerOptions.length})</SelectItem>
                    {customerOptions.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 4. Month Filter (Ascending Chronological) */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                  <Calendar className="h-3 w-3" /> Maturity Month
                </Label>
                <Select value={selectedMonth} onValueChange={(v) => { setSelectedMonth(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs bg-background font-mono">
                    <SelectValue placeholder="All Months" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Maturity Months</SelectItem>
                    {monthOptions.map((m) => {
                      const [y, mm] = m.split("-");
                      const monthName = new Date(Number(y), Number(mm) - 1, 1).toLocaleString("default", { month: "short", year: "numeric" });
                      return (
                        <SelectItem key={m} value={m} className="font-mono text-xs">
                          {monthName} ({m})
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              {/* 5. Status Filter */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> PDC Status
                </Label>
                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses ({pdcs.length})</SelectItem>
                    <SelectItem value="due">Due / In Hand ({pdcs.filter(p => p.status === "In Hand" || p.status === "Returned").length})</SelectItem>
                    <SelectItem value="posted">Posted / Banking ({pdcs.filter(p => p.status === "Deposited" || p.status === "Cleared").length})</SelectItem>
                    <SelectItem value="In Hand">In Hand</SelectItem>
                    <SelectItem value="Deposited">Deposited to Bank</SelectItem>
                    <SelectItem value="Cleared">Cleared</SelectItem>
                    <SelectItem value="Returned">Returned / Bounced</SelectItem>
                    <SelectItem value="Cancelled">Cancelled</SelectItem>
                    <SelectItem value="Replaced">Replaced with Cash</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Sub-row: Date Range & Search & Sort Order */}
            <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 pt-1 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
              <div className="sm:col-span-4 relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  className="pl-8 h-8 text-xs bg-background"
                  placeholder="Search cheque #, bank, customer, property, unit..."
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
                />
              </div>

              <div className="sm:col-span-3 flex items-center gap-1.5">
                <Label className="text-[11px] text-muted-foreground whitespace-nowrap">From Date:</Label>
                <Input
                  type="date"
                  className="h-8 text-xs bg-background"
                  value={fromDate}
                  onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
                />
              </div>

              <div className="sm:col-span-3 flex items-center gap-1.5">
                <Label className="text-[11px] text-muted-foreground whitespace-nowrap">To Date:</Label>
                <Input
                  type="date"
                  className="h-8 text-xs bg-background"
                  value={toDate}
                  onChange={(e) => { setToDate(e.target.value); setPage(1); }}
                />
              </div>

              <div className="sm:col-span-2 flex items-center gap-1.5 justify-end">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs w-full gap-1"
                  onClick={() => setSortAsc(!sortAsc)}
                  title="Toggle Ascending / Descending order"
                >
                  <ArrowUpDown className="h-3 w-3" /> {sortAsc ? "Sort: Ascending ↑" : "Sort: Descending ↓"}
                </Button>
              </div>
            </div>
          </div>

          {/* Filter Status Summary Banner */}
          <div className="flex items-center justify-between text-xs px-1">
            <span className="text-muted-foreground">
              Showing <strong className="text-foreground">{filteredPdcs.length}</strong> of {pdcs.length} cheques
              {selectedProperty !== "all" ? ` • Property: ${selectedProperty}` : ""}
              {selectedUnit !== "all" ? ` • Unit: ${selectedUnit}` : ""}
              {selectedCustomer !== "all" ? ` • Customer: ${selectedCustomer}` : ""}
              {selectedMonth !== "all" ? ` • Month: ${selectedMonth}` : ""}
            </span>
            <span className="font-mono">
              Active Total: <strong className="text-emerald-600 font-bold">QR {totalFilteredAmount.toLocaleString()}</strong>
              {pdcTotals.excludedCount > 0 && (
                <span className="text-muted-foreground ml-2">
                  (excl. {pdcTotals.excludedCount} cancelled/returned; gross QR {pdcTotals.grossTotal.toLocaleString()})
                </span>
              )}
            </span>
          </div>

          {/* ── PDC DATA TABLE ───────────────────────────────────────────────── */}
          {loading ? (
            <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" /> Loading PDC register from database...
            </div>
          ) : (
            <>
              <div className="border rounded-lg overflow-hidden bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 text-xs">
                      <TableHead className="font-bold cursor-pointer" onClick={() => { setSortField("cheque_date"); setSortAsc(!sortAsc); }}>
                        Cheque Date {sortField === "cheque_date" && (sortAsc ? "↑" : "↓")}
                      </TableHead>
                      <TableHead className="font-bold cursor-pointer" onClick={() => { setSortField("cheque_number"); setSortAsc(!sortAsc); }}>
                        Cheque No. {sortField === "cheque_number" && (sortAsc ? "↑" : "↓")}
                      </TableHead>
                      <TableHead className="font-bold">Bank</TableHead>
                      <TableHead className="font-bold">Property</TableHead>
                      <TableHead className="font-bold">Unit</TableHead>
                      <TableHead className="font-bold cursor-pointer" onClick={() => { setSortField("tenant_name"); setSortAsc(!sortAsc); }}>
                        Customer / Tenant {sortField === "tenant_name" && (sortAsc ? "↑" : "↓")}
                      </TableHead>
                      <TableHead className="text-right font-bold cursor-pointer" onClick={() => { setSortField("amount"); setSortAsc(!sortAsc); }}>
                        Amount (QAR) {sortField === "amount" && (sortAsc ? "↑" : "↓")}
                      </TableHead>
                      <TableHead className="font-bold text-center">Status</TableHead>
                      <TableHead className="font-bold text-center">Actions &amp; GL</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginated.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={9} className="text-center py-10 text-muted-foreground text-xs">
                          No post-dated cheques match the active Property, Unit, Date, Month, or Customer filter criteria.
                        </TableCell>
                      </TableRow>
                    )}
                    {paginated.map((pdc) => {
                      const fmtDate = (() => {
                        const s = String(pdc.cheque_date || "").slice(0, 10);
                        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
                          const [y, m, d] = s.split("-");
                          return `${d}-${m}-${y}`;
                        }
                        return pdc.cheque_date;
                      })();
                      return (
                      <TableRow key={pdc.id} className="hover:bg-muted/30 text-xs">
                        <TableCell className="font-mono text-xs font-semibold">{fmtDate}</TableCell>
                        <TableCell className="font-mono font-bold text-xs text-primary">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{pdc.cheque_number}</span>
                            {(pdc.isGuaranteeCheque || pdc.cheque_date === "2036-12-31" || String(pdc.bank_name || "").includes("Guarantee") || String(pdc.notes || "").toLowerCase().includes("guarantee cheque")) && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 bg-amber-500/10 text-amber-700 border-amber-300 font-semibold">
                                Guarantee Cheque
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">{pdc.bank_name || "-"}</TableCell>
                        <TableCell className="text-xs">{pdc.property_name || "—"}</TableCell>
                        <TableCell className="text-xs font-mono font-medium">{pdc.unit_ref || "—"}</TableCell>
                        <TableCell className="text-xs font-medium">{pdc.tenant_name || "—"}</TableCell>
                        <TableCell className="text-right font-bold font-mono text-xs">
                          <div>{Number(pdc.amount).toLocaleString()}</div>
                          {pdc.paid_amount != null && pdc.paid_amount > 0 && (
                            <div className="text-[10px] font-normal">
                              <span className="text-purple-600 dark:text-purple-400">Paid: {Number(pdc.paid_amount).toLocaleString()}</span>
                              {Number(pdc.amount) - Number(pdc.paid_amount) > 0.01 && (
                                <span className="text-amber-600 dark:text-amber-400 ml-1">Due: {(Number(pdc.amount) - Number(pdc.paid_amount)).toLocaleString()}</span>
                              )}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge
                            variant={
                              pdc.status === "In Hand" ? "default" :
                              pdc.status === "Deposited" ? "secondary" :
                              pdc.status === "Cleared" ? "outline" :
                              "destructive"
                            }
                            className={`text-[11px] capitalize ${
                              pdc.status === "Cleared" ? "bg-emerald-500/15 text-emerald-700 border-emerald-300 font-semibold" :
                              pdc.status === "Returned" ? "bg-red-500/15 text-red-700 border-red-300 font-semibold" :
                              pdc.status === "Deposited" ? "bg-blue-500/15 text-blue-700 border-blue-300 font-semibold" :
                              pdc.status === "Cancelled" ? "bg-gray-400/20 text-gray-700 border-gray-300 font-semibold" :
                              pdc.status === "Replaced" ? "bg-purple-500/15 text-purple-700 border-purple-300 font-semibold" :
                              pdc.status === "Partial Cash" ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 font-semibold" :
                              ""
                            }`}
                          >
                            {pdc.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            {(() => {
                              const linkedLease = leases?.find((l) => l.id === pdc.lease_id || l.tenantName === pdc.tenant_name || l.unit === pdc.unit_ref);
                              const isVacatedLease = Boolean(linkedLease && (linkedLease.status === "closed" || (linkedLease as any).earlyVacate));

                              if (pdc.status === "Returned" && isVacatedLease) {
                                return (
                                  <span className="text-[10px] font-medium text-muted-foreground italic px-1.5 py-0.5 rounded bg-muted/40">
                                    Lease Vacated
                                  </span>
                                );
                              }

                              const chqKey = String(pdc.cheque_number || pdc.id);
                              const histCount = (receiptHistory[chqKey] || []).length;

                              return (
                                <>
                                  <Button
                                    size="sm"
                                    variant={histCount > 1 || pdc.status === "Partial Cash" ? "outline" : "ghost"}
                                    className={`h-6 text-xs gap-1 px-1.5 ${
                                      histCount > 1
                                        ? "border-amber-400 bg-amber-50/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100"
                                        : "text-primary"
                                    }`}
                                    onClick={() => handleViewReceipt(pdc)}
                                    title="View payment receipt(s)"
                                  >
                                    <Receipt className="h-3 w-3" />
                                    {histCount > 1 ? `Receipts (${histCount})` : "Receipt"}
                                  </Button>

                                  {/* In Hand actions */}
                                  {pdc.status === "In Hand" && (
                                    <>
                                      <Button size="sm" className="h-6 text-xs px-2" onClick={() => openGlConfirm(pdc, "deposit")}>
                                        Deposit
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-6 text-xs px-2 border-purple-300 text-purple-700 hover:bg-purple-50" onClick={() => openCashModal(pdc)}>
                                        <Banknote className="h-3 w-3 mr-1" /> Cash
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-6 text-xs px-2 border-blue-300 text-blue-700 hover:bg-blue-50" onClick={() => openBankTransferModal(pdc)}>
                                        <ArrowRightLeft className="h-3 w-3 mr-1" /> Transfer
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-6 text-xs px-2 border-rose-300 text-rose-700 hover:bg-rose-50" onClick={() => openGlConfirm(pdc, "cancel")}>
                                        <XCircle className="h-3 w-3 mr-1" /> Cancel
                                      </Button>
                                    </>
                                  )}

                                  {/* Partial Cash actions (allow paying remaining cash balance + view receipts) */}
                                  {pdc.status === "Partial Cash" && (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-6 text-xs px-2 border-purple-400 bg-purple-50/50 text-purple-700 hover:bg-purple-100"
                                        onClick={() => openCashModal(pdc)}
                                      >
                                        <Banknote className="h-3 w-3 mr-1" /> Pay Cash
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-6 text-xs px-2 border-blue-400 bg-blue-50/50 text-blue-700 hover:bg-blue-100"
                                        onClick={() => openBankTransferModal(pdc)}
                                      >
                                        <ArrowRightLeft className="h-3 w-3 mr-1" /> Transfer
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-6 text-xs px-2 border-rose-300 text-rose-700 hover:bg-rose-50"
                                        onClick={() => openGlConfirm(pdc, "cancel")}
                                      >
                                        <XCircle className="h-3 w-3 mr-1" /> Cancel
                                      </Button>
                                    </>
                                  )}

                                  {/* Deposited actions */}
                                  {pdc.status === "Deposited" && (
                                    <>
                                      <Button size="sm" variant="outline" className="h-6 text-xs border-emerald-500 text-emerald-600 hover:bg-emerald-50 px-2" onClick={() => openGlConfirm(pdc, "clear")}>
                                        Clear
                                      </Button>
                                      <Button size="sm" variant="destructive" className="h-6 text-xs px-2" onClick={() => openGlConfirm(pdc, "return")}>
                                        Return
                                      </Button>
                                    </>
                                  )}

                                  {/* Returned actions for active non-vacated leases */}
                                  {pdc.status === "Returned" && (
                                    <>
                                      <Button size="sm" variant="outline" className="h-6 text-xs border-blue-500 text-blue-600 hover:bg-blue-50 px-2" disabled={actionLoading} onClick={() => openGlConfirm(pdc, "deposit")}>
                                        Re-Deposit
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-6 text-xs border-rose-400 text-rose-700 dark:text-rose-400 hover:bg-rose-50 px-2 font-semibold"
                                        onClick={() => {
                                          openPrintable7DayLegalNotice({
                                            chequeNo: String(pdc.cheque_number),
                                            chequeDate: String(pdc.cheque_date),
                                            bankName: pdc.bank_name || "Drawee Bank",
                                            amount: Number(pdc.amount) || 0,
                                            returnReason: pdc.return_reason || pdc.returnReason || dishonorReason || "عدم كفاية الرصيد (Insufficient Funds)",
                                            tenantName: pdc.tenant_name || "Tenant",
                                            tenantQid: (pdc as any).tenant_qid || (linkedLease as any)?.tenantQid,
                                            propertyName: pdc.property_name || "Portfolio",
                                            unitRef: pdc.unit_ref || "Unit",
                                          });
                                        }}
                                        title="Generate official 7-Day Legal Notice (Article 357 Penal Code)"
                                      >
                                        <Scale className="h-3 w-3 mr-1 text-rose-600" /> 7-Day Notice
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-6 text-xs border-blue-400 text-blue-700 dark:text-blue-400 hover:bg-blue-50 px-2 font-semibold"
                                        onClick={() => {
                                          openPrintableRdcFilingPack({
                                            chequeNo: String(pdc.cheque_number),
                                            chequeDate: String(pdc.cheque_date),
                                            bankName: pdc.bank_name || "Drawee Bank",
                                            amount: Number(pdc.amount) || 0,
                                            returnReason: pdc.return_reason || pdc.returnReason || dishonorReason || "عدم كفاية الرصيد (Insufficient Funds)",
                                            tenantName: pdc.tenant_name || "Tenant",
                                            tenantQid: (pdc as any).tenant_qid || (linkedLease as any)?.tenantQid,
                                            propertyName: pdc.property_name || "Portfolio",
                                            unitRef: pdc.unit_ref || "Unit",
                                          });
                                        }}
                                        title="Generate Rental Dispute Committee (RDC) Case Dossier"
                                      >
                                        <FileText className="h-3 w-3 mr-1 text-blue-600" /> RDC Pack
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-6 text-xs border-purple-300 text-purple-700 hover:bg-purple-50 px-2" disabled={actionLoading} onClick={() => openCashModal(pdc)}>
                                        <Banknote className="h-3 w-3 mr-1" /> Cash
                                      </Button>
                                      <Button size="sm" variant="outline" className="h-6 text-xs border-blue-300 text-blue-700 hover:bg-blue-50 px-2" disabled={actionLoading} onClick={() => openBankTransferModal(pdc)}>
                                        <ArrowRightLeft className="h-3 w-3 mr-1" /> Transfer
                                      </Button>
                                    </>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination */}
              {filteredPdcs.length > PAGE_SIZE && (
                <div className="flex items-center justify-between mt-4 text-xs text-muted-foreground">
                  <span>Showing {((page - 1) * PAGE_SIZE) + 1}–{Math.min(page * PAGE_SIZE, filteredPdcs.length)} of {filteredPdcs.length}</span>
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" className="h-7" disabled={page === 1} onClick={() => setPage(p => p - 1)}>← Prev</Button>
                    {Array.from({ length: totalPages }, (_, i) => i + 1).filter(p => Math.abs(p - page) <= 2).map(p => (
                      <Button key={p} size="sm" variant={p === page ? "default" : "outline"} className="h-7 w-7 p-0" onClick={() => setPage(p)}>{p}</Button>
                    ))}
                    <Button size="sm" variant="outline" className="h-7" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>Next →</Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      {/* ── PARTIAL CASH RECEIPT HISTORY MODAL ─────────────────────────────── */}
      <Dialog open={receiptHistoryOpen} onOpenChange={setReceiptHistoryOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <Receipt className="h-5 w-5 text-amber-600" />
              Cash Payment Receipts — Cheque #{receiptHistoryPdc?.cheque_number}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              All partial cash payment receipts for this PDC. Each instalment is a separate receipt.
            </DialogDescription>
          </DialogHeader>

          {receiptHistoryPdc && (() => {
            const history = receiptHistory[receiptHistoryPdc.cheque_number] || [];
            const current = history[receiptHistoryIndex];
            const totalPaid = history.reduce((s, r) => s + (r.totalCollected || 0), 0);
            const chequeAmt = Number(receiptHistoryPdc.amount) || 0;

            return (
              <div className="space-y-3 text-xs">
                {/* Summary bar */}
                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                  <div>
                    <span className="text-muted-foreground">Cheque Amount: </span>
                    <span className="font-mono font-bold">QR {chequeAmt.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total Paid: </span>
                    <span className="font-mono font-bold text-green-600">QR {totalPaid.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Remaining: </span>
                    <span className={`font-mono font-bold ${chequeAmt - totalPaid > 0 ? "text-amber-600" : "text-green-600"}`}>
                      QR {Math.max(0, chequeAmt - totalPaid).toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Navigator */}
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-semibold">
                    Receipt {receiptHistoryIndex + 1} of {history.length}
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="h-7 px-3" disabled={receiptHistoryIndex === 0} onClick={() => setReceiptHistoryIndex(i => i - 1)}>← Prev</Button>
                    <Button size="sm" variant="outline" className="h-7 px-3" disabled={receiptHistoryIndex === history.length - 1} onClick={() => setReceiptHistoryIndex(i => i + 1)}>Next →</Button>
                  </div>
                </div>

                {/* Receipt detail card */}
                {current && (
                  <div className="rounded-lg border bg-background p-4 space-y-2.5">
                    <div className="flex justify-between items-center border-b pb-2">
                      <div>
                        <div className="font-bold text-sm">{current.receiptNo}</div>
                        <div className="text-muted-foreground text-[11px]">{current.acknowledgementNo}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-muted-foreground">Date</div>
                        <div className="font-mono font-bold">{showDate(current.date)}</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div><span className="text-muted-foreground">Tenant: </span><span className="font-medium">{current.tenantName}</span></div>
                      <div><span className="text-muted-foreground">Unit: </span><span className="font-medium">{current.unitRef}</span></div>
                      <div><span className="text-muted-foreground">Property: </span><span className="font-medium">{current.propertyName}</span></div>
                      <div><span className="text-muted-foreground">Mode: </span><span className="font-medium">{current.depositMode}</span></div>
                    </div>

                    <div className="flex justify-between items-center rounded-md bg-green-50 border border-green-200 px-3 py-2 mt-1">
                      <span className="font-semibold text-green-800">Amount Collected</span>
                      <span className="font-mono font-bold text-green-700 text-sm">QR {(current.totalCollected || 0).toLocaleString()}</span>
                    </div>

                    {current.notes && (
                      <div className="text-[11px] text-muted-foreground bg-muted/30 rounded p-2 leading-relaxed">
                        {current.notes}
                      </div>
                    )}

                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full h-7 text-xs gap-1"
                      onClick={() => {
                        setReceiptData(current);
                        setReceiptHistoryOpen(false);
                        setReceiptOpen(true);
                      }}
                    >
                      <Receipt className="h-3 w-3" /> Open Full Receipt
                    </Button>
                  </div>
                )}

                {history.length === 0 && (
                  <div className="text-center text-muted-foreground py-6">No receipts recorded for this PDC yet.</div>
                )}
              </div>
            );
          })()}

          <DialogFooter>
            <Button variant="outline" onClick={() => setReceiptHistoryOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addPdcOpen} onOpenChange={setAddPdcOpen}>
        <DialogContent className="sm:max-w-5xl w-[95vw] max-h-[88vh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-6 pt-5 pb-3 border-b shrink-0">
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <Plus className="h-5 w-5 text-primary" /> {collectionType === "PDC" ? "Register Post-Dated Cheques (PDC)" : `Collect ${collectionType}`}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {collectionType === "PDC" ? "Add post-dated cheques in full collection format, post double-entry GL, and issue an official acknowledgement receipt." : "Collect the selected tenant amount, post the double-entry finance transaction, and issue an official receipt."}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-6 py-3.5 space-y-3.5 text-xs">
            <div className="rounded-lg border bg-muted/30 p-3">
              <Label className="text-[11px] font-semibold">Collection Type</Label>
              <Select value={collectionType} onValueChange={(value) => setCollectionType(value as typeof collectionType)}>
                <SelectTrigger className="mt-1 h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PDC">Post-Dated Cheques (PDC)</SelectItem>
                  <SelectItem value="Direct Bank Transfer">Direct Bank Transfer (Rent / Advance - No PDC)</SelectItem>
                  <SelectItem value="Direct Security Deposit Transfer">Direct Transfer of Security Deposit (GL 21500001)</SelectItem>
                  <SelectItem value="Direct Kahramaa Deposit Transfer">Direct Transfer of Kahramaa Deposit (GL 21100)</SelectItem>
                  <SelectItem value="Other Amount">Other Amount / Service Fee (Cash Desk)</SelectItem>
                </SelectContent>
              </Select>
              {collectionType === "PDC" && (
                <div className="mt-2 flex items-center gap-2">
                  <Label className="text-[11px] font-semibold whitespace-nowrap">Transaction Date</Label>
                  <Input type="date" value={pdcTransactionDate} onChange={(e) => setPdcTransactionDate(e.target.value)} className="h-8 w-44 text-xs bg-background" />
                  <span className="text-[10px] text-muted-foreground">Date the cheques are booked in the ledger (Dr PDC In Hand / Cr Customer PDC Liability)</span>
                </div>
              )}
            </div>

            {/* Lease Selector & Details */}
            <div className="rounded-lg border bg-muted/30 p-3.5 space-y-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-primary" /> Lease / Tenant Agreement <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={selectedLeaseId}
                  onValueChange={(v) => {
                    setSelectedLeaseId(v);
                    const lease = leases.find(l => l.id === v);
                    if (lease) {
                      const rentStr = String(lease.monthlyRent || "");
                      const leaseStart = lease.startDate || new Date().toISOString().split("T")[0];
                      const leaseEnd = lease.endDate || leaseStart;
                      const contractTenure = `${leaseStart} to ${leaseEnd}`;
                      setGenPrefix(`PDC-${lease.unit?.replace(/\s+/g, '') || 'Flat'}-`);
                      setGenStartDate(leaseStart);
                      setAddPdcRows(prev => prev.map(r => ({
                        ...r,
                        amount: rentStr,
                        chequeDate: r.chequeDate || leaseStart,
                        period: contractTenure,
                      })));
                    }
                  }}
                >
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="Select tenant lease agreement" />
                  </SelectTrigger>
                  <SelectContent>
                    {leases.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.tenantName} — {l.unit} ({l.property}) • QR {l.monthlyRent?.toLocaleString()}/mo
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 border-t pt-3">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">Lease Start Date</Label>
                  <Input className="h-8 text-xs bg-background" type="date" value={leases.find(l => l.id === selectedLeaseId)?.startDate || ""} readOnly />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">Lease End Date</Label>
                  <Input className="h-8 text-xs bg-background" type="date" value={leases.find(l => l.id === selectedLeaseId)?.endDate || ""} readOnly />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">All PDCs File (Optional)</Label>
                  <Input className="h-8 text-xs bg-background" type="file" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls" onChange={event => setBatchPdcFile(event.target.files?.[0] || null)} />
                  {batchPdcFile && <p className="text-[10px] text-muted-foreground truncate">Attached: {batchPdcFile.name}</p>}
                </div>
              </div>
            </div>

            {/* Quick Auto-Schedule Generator (Full Width Dedicated Card) */}
            {collectionType === "PDC" && (
              <div className="border rounded-lg p-3 bg-muted/20 space-y-2">
                <div className="flex justify-between items-center text-[11px] font-bold text-muted-foreground uppercase tracking-wide">
                  <span className="flex items-center gap-1.5 text-foreground font-semibold">
                    ⚡ Quick Generator
                  </span>
                  <span className="font-normal lowercase text-[10px]">auto-fills cheque numbers & monthly maturity dates</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-center max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Cheque Count</Label>
                    <Input
                      className="h-8 text-xs font-mono text-center bg-background"
                      placeholder="Qty"
                      title="Number of cheques"
                      value={genCount}
                      onChange={e => setGenCount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Cheque Prefix</Label>
                    <Input
                      className="h-8 text-xs font-mono bg-background"
                      placeholder="Prefix e.g. PDC-"
                      title="Cheque Number Prefix"
                      value={genPrefix}
                      onChange={e => setGenPrefix(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">First Maturity Date</Label>
                    <Input
                      type="date"
                      className="h-8 text-xs bg-background"
                      title="Start Maturity Date"
                      value={genStartDate}
                      onChange={e => setGenStartDate(e.target.value)}
                    />
                  </div>
                  <div className="pt-4">
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 w-full text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                      onClick={handleGeneratePdcSchedule}
                    >
                      ⚡ Auto-Generate Schedule
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {(collectionType === "Direct Bank Transfer" ||
              collectionType === "Direct Security Deposit Transfer" ||
              collectionType === "Direct Kahramaa Deposit Transfer") && (
              <div className="rounded-lg border border-cyan-500/30 bg-cyan-50/40 dark:bg-cyan-950/20 p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-cyan-900 dark:text-cyan-200 font-semibold text-xs border-b border-cyan-200/50 pb-2">
                  <Building2 className="h-4 w-4 text-cyan-600" />
                  <span>
                    {collectionType === "Direct Security Deposit Transfer"
                      ? "Direct Bank Transfer — Security Deposit Receipt"
                      : collectionType === "Direct Kahramaa Deposit Transfer"
                      ? "Direct Bank Transfer — Kahramaa Utility Deposit Receipt"
                      : "Direct Bank Wire / Online Deposit Details (Rent - No PDC)"}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Receiving Company Bank Account *</Label>
                    <Select value={directBankTransferAccount} onValueChange={setDirectBankTransferAccount}>
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {bankAccounts.map((b) => (
                          <SelectItem key={b.accountNumber} value={b.accountNumber}>
                            {b.accountTitle} ({b.bankName} · GL {b.glCode})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Transfer Reference / Wire UTR # *</Label>
                    <Input
                      className="h-8 text-xs font-mono bg-background"
                      value={directBankTransferRef}
                      onChange={e => setDirectBankTransferRef(e.target.value)}
                      placeholder="e.g. TXN-998822 / CBQ-WIRE-01"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Transfer Date *</Label>
                    <Input
                      type="date"
                      className="h-8 text-xs bg-background"
                      value={directBankTransferDate}
                      onChange={e => setDirectBankTransferDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Amount Received (QAR) *</Label>
                    <Input
                      type="number"
                      min="0"
                      className="h-8 text-xs font-mono font-bold bg-background"
                      value={otherCollectionAmount}
                      onChange={e => setOtherCollectionAmount(e.target.value)}
                      placeholder="e.g. 6500"
                    />
                  </div>
                </div>

                {/* Double-entry Impact Preview */}
                {parseFloat(otherCollectionAmount) > 0 && (
                  <div className="rounded border border-cyan-500/20 bg-background/80 p-2.5 text-[11px] font-mono space-y-1">
                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wide">
                      Double-Entry Impact (Immediate Ledger Posting):
                    </div>
                    <div className="flex justify-between text-cyan-700 dark:text-cyan-300">
                      <span>Dr. {bankAccounts.find(b => b.accountNumber === directBankTransferAccount)?.glCode || "12000006"} - {bankAccounts.find(b => b.accountNumber === directBankTransferAccount)?.accountTitle || "Al Ameen (Oryx) - Dukhan Bank"}</span>
                      <span className="font-bold">QAR {parseFloat(otherCollectionAmount).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
                      <span>
                        {collectionType === "Direct Security Deposit Transfer"
                          ? "Cr. 21500001 - Tenant Security Deposits Held"
                          : collectionType === "Direct Kahramaa Deposit Transfer"
                          ? "Cr. 21100 - Kahramaa / Utility Deposit Liability"
                          : "Cr. 12413001 - Customer / Tenant Receivables"}
                      </span>
                      <span className="font-bold">QAR {parseFloat(otherCollectionAmount).toLocaleString()}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {collectionType === "Other Amount" && (
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-[11px] font-semibold">Amount (QAR) *</Label><Input type="number" min="0" className="h-8 text-xs" value={otherCollectionAmount} onChange={e => setOtherCollectionAmount(e.target.value)} /></div>
                  <div className="space-y-1"><Label className="text-[11px] font-semibold">Description</Label><Input className="h-8 text-xs" value={otherCollectionDescription} onChange={e => setOtherCollectionDescription(e.target.value)} placeholder="Collection reason" /></div>
                </div>
                <p className="text-[11px] text-muted-foreground">This collection will post to the tenant ledger and generate a receipt for the selected lease.</p>
              </div>
            )}

            {/* PDC Schedule Table with exact collection columns: #, Cheque No., Bank, Maturity Date, Period, Amount (QAR) */}
            <div className={collectionType === "PDC" ? "space-y-2" : "hidden"}>
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-1.5 font-bold text-xs uppercase tracking-wider text-muted-foreground">
                  <Receipt className="h-4 w-4 text-primary" />
                  PDC Collection Schedule ({addPdcRows.length} Cheques)
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-foreground">
                    Total: QR {addPdcRows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0).toLocaleString()}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1 border-primary/40 text-primary hover:bg-primary/5"
                    onClick={() => {
                      const nextId = String(addPdcRows.length + 1);
                      const last = addPdcRows[addPdcRows.length - 1];
                      const lease = leases.find(l => l.id === selectedLeaseId);
                      const defaultDate = last?.chequeDate || genStartDate || new Date().toISOString().split("T")[0];
                      const defaultPeriod = last?.period || (lease ? `${lease.startDate} to ${lease.endDate}` : "Rent Instalment");
                      setAddPdcRows([
                        ...addPdcRows,
                        {
                          id: nextId,
                          chequeNo: `${genPrefix || 'PDC-'}${String(addPdcRows.length + 1).padStart(3, '0')}`,
                          bank: last?.bank || "Qatar National Bank (QNB)",
                          chequeDate: defaultDate,
                          period: defaultPeriod,
                          amount: last?.amount || String(lease?.monthlyRent || "6500"),
                        }
                      ]);
                    }}
                  >
                    <Plus className="h-3 w-3" /> Add Row
                  </Button>
                </div>
              </div>

              <div className="border rounded-lg overflow-x-auto bg-background">
                <table className="w-full min-w-[1020px] text-xs">
                  <thead className="bg-muted/60 text-muted-foreground font-semibold border-b">
                    <tr>
                      <th className="py-2.5 px-2 text-center w-10">#</th>
                      <th className="py-2.5 px-2 text-left w-36">Cheque No. <span className="text-destructive">*</span></th>
                      <th className="py-2.5 px-2 text-left w-40">Bank</th>
                      <th className="py-2.5 px-2 text-left w-48">Maturity Date <span className="text-destructive">*</span></th>
                      <th className="py-2.5 px-2 text-left min-w-[220px]">Period (Tenure / Instalment)</th>
                      <th className="py-2.5 px-2 text-right w-28">Amount (QAR) <span className="text-destructive">*</span></th>
                      <th className="py-2.5 px-2 text-left w-44">PDC File (Optional)</th>
                      <th className="py-2.5 px-1 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {addPdcRows.map((row, idx) => (
                      <tr key={row.id || idx} className="hover:bg-muted/20">
                        <td className="py-2 px-2 text-center font-mono text-muted-foreground font-bold">{idx + 1}</td>
                        <td className="py-2 px-2">
                          <Input
                            className="h-8 text-xs font-mono font-bold w-full"
                            placeholder="e.g. QNB-001"
                            value={row.chequeNo}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAddPdcRows(rows => rows.map((r, i) => i === idx ? { ...r, chequeNo: val } : r));
                            }}
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            className="h-8 text-xs w-full"
                            placeholder="Bank Name"
                            value={row.bank}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAddPdcRows(rows => rows.map((r, i) => i === idx ? { ...r, bank: val } : r));
                            }}
                          />
                        </td>
                        <td className="py-2 px-2">
                          <div className="relative flex items-center">
                            <Input
                              id={`maturity-date-input-${idx}`}
                              type="date"
                              className="h-8 text-xs font-mono w-full pr-8 bg-background cursor-pointer"
                              value={row.chequeDate}
                              onChange={(e) => {
                                const val = e.target.value;
                                setAddPdcRows(rows => rows.map((r, i) => i === idx ? { ...r, chequeDate: val } : r));
                              }}
                            />
                            <button
                              type="button"
                              title="Click to open calendar picker"
                              aria-label="Open Calendar Picker"
                              className="absolute right-2 text-primary hover:text-primary/80 transition-colors p-0.5 rounded cursor-pointer"
                              onClick={() => {
                                const el = document.getElementById(`maturity-date-input-${idx}`) as HTMLInputElement | null;
                                if (el) {
                                  try {
                                    if (typeof el.showPicker === 'function') {
                                      el.showPicker();
                                    } else {
                                      el.focus();
                                    }
                                  } catch {
                                    el.focus();
                                  }
                                }
                              }}
                            >
                              <Calendar className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            className="h-8 text-xs w-full bg-background"
                            placeholder="e.g. 2026-10-26 to 2027-10-25"
                            value={row.period}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAddPdcRows(rows => rows.map((r, i) => i === idx ? { ...r, period: val } : r));
                            }}
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="number"
                            step="0.01"
                            className="h-8 text-xs font-mono font-bold text-right w-full"
                            placeholder="6500"
                            value={row.amount}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAddPdcRows(rows => rows.map((r, i) => i === idx ? { ...r, amount: val } : r));
                            }}
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            className="h-8 text-[11px] w-full"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              setAddPdcRows(rows => rows.map((r, i) => i === idx ? { ...r, file } : r));
                            }}
                          />
                          {row.file && <span className="block truncate text-[9px] text-muted-foreground mt-0.5">{row.file.name}</span>}
                        </td>
                        <td className="py-2 px-1 text-center">
                          {addPdcRows.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                              onClick={() => setAddPdcRows(rows => rows.filter((_, i) => i !== idx))}
                            >
                              <XCircle className="h-4 w-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Double Entry Accounting Impact Summary */}
            <div className="rounded-lg border border-purple-200 bg-purple-50/50 p-2.5 text-xs text-purple-900 flex items-center justify-between">
              <div>
                <span className="font-semibold block">Automatic Double-Entry Posting:</span>
                <span className="text-[11px] opacity-80">DR 12900 PDC In Hand / CR 21400 Customer PDC Liability (Posted per cheque).</span>
              </div>
              <div className="text-right">
                <span className="text-xs font-mono font-bold">Total: QR {addPdcRows.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0).toLocaleString()}</span>
              </div>
            </div>
          </div>

          <DialogFooter className="px-6 py-3 border-t shrink-0 bg-muted/20 gap-2">
            <Button variant="outline" onClick={() => setAddPdcOpen(false)} disabled={addPdcLoading}>
              Cancel
            </Button>
            <Button 
              className="bg-purple-600 hover:bg-purple-700 text-white"
              onClick={() => void runSave(handleAddPdc)} 
              disabled={addPdcLoading || !selectedLeaseId || addPdcRows.length === 0 || (collectionType !== "PDC" && !otherCollectionAmount)}
            >
              {addPdcLoading ? <><Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> Posting Collection…</> : collectionType === "PDC" ? "Save PDCs & Issue Receipt" : "Post Collection & Issue Receipt"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── CASH REPLACEMENT & SETTLEMENT CONFIRMATION MODAL (2-STEP STEPPER) ───────────── */}
      <Dialog open={cashModalOpen} onOpenChange={setCashModalOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <Banknote className="h-5 w-5 text-purple-600" />
              Cash Settlement in Place of Cheque
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {cashStep === 1
                ? "Step 1 of 2: Verify tenant details and enter the confirmed cash collected."
                : "Step 2 of 2: Review double-entry accounting impact for cash receipt & cheque cancellation."}
            </DialogDescription>
          </DialogHeader>

          {/* Stepper Tabs Bar */}
          <div className="flex items-center gap-2 border-b pb-2 text-xs">
            <button
              type="button"
              onClick={() => setCashStep(1)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all ${
                cashStep === 1
                  ? "bg-purple-600 text-white shadow-sm"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-background/20 text-[10px] flex items-center justify-center font-bold">1</span>
              Collection Details
            </button>
            <button
              type="button"
              onClick={() => {
                if (cashAmount && parseFloat(cashAmount) > 0) setCashStep(2);
              }}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold transition-all ${
                cashStep === 2
                  ? "bg-purple-600 text-white shadow-sm"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-background/20 text-[10px] flex items-center justify-center font-bold">2</span>
              GL &amp; Sub-Ledger Impact
            </button>
          </div>

          {cashPdc && (
            <div className="space-y-3.5 py-1 text-xs">
              {/* STEP 1: Collection details */}
              {cashStep === 1 && (
                <div className="space-y-3">
                  {/* Cheque Summary Card */}
                  <div className="rounded-lg border bg-muted/40 p-3 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-medium">Cheque Number:</span>
                      <span className="font-mono font-bold text-primary">{cashPdc.cheque_number}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-medium">Customer / Tenant:</span>
                      <span className="font-semibold text-foreground">{cashPdc.tenant_name || "—"}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-medium">Property &amp; Unit:</span>
                      <span>{cashPdc.property_name || "—"} • {cashPdc.unit_ref || "—"}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-medium">Original Cheque Amount:</span>
                      <span className="font-mono font-bold text-foreground">QR {Number(cashPdc.amount || 0).toLocaleString()}</span>
                    </div>
                    {cashPdc.paid_amount != null && cashPdc.paid_amount > 0 && (
                      <>
                        <div className="flex justify-between text-purple-700 dark:text-purple-300">
                          <span className="font-medium">Previously Paid in Cash:</span>
                          <span className="font-mono font-bold">QR {Number(cashPdc.paid_amount).toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-amber-700 dark:text-amber-300 font-semibold border-t pt-1">
                          <span>Remaining Balance Due:</span>
                          <span className="font-mono font-bold">QR {Math.max(0, Number(cashPdc.amount || 0) - Number(cashPdc.paid_amount)).toLocaleString()}</span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Amount input with live discrepancy warning */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold">
                        Cash Amount Paying Now (QAR) <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        className="h-8 text-xs font-mono font-bold"
                        placeholder="Enter cash amount"
                        value={cashAmount}
                        onChange={(e) => setCashAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold">Settlement Date</Label>
                      <Input
                        type="date"
                        className="h-8 text-xs"
                        value={cashReceiptDate}
                        onChange={(e) => setCashReceiptDate(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Discrepancy / Completion indicator */}
                  {(() => {
                    const original = Number(cashPdc.amount || 0);
                    const alreadyPaid = Number(cashPdc.paid_amount || 0);
                    const remaining = Math.max(0, original - alreadyPaid);
                    const actual = parseFloat(cashAmount) || 0;
                    const totalAfter = alreadyPaid + actual;

                    if (actual === remaining && remaining > 0) {
                      return (
                        <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-2 text-[11px] text-emerald-800 flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                          <span>This payment of QR {actual.toLocaleString()} will <strong>fully settle</strong> the cheque (Cheque will be cancelled &amp; closed).</span>
                        </div>
                      );
                    }
                    if (actual < remaining) {
                      const stillRemaining = remaining - actual;
                      return (
                        <div className="rounded-md border border-amber-200 bg-amber-50/70 p-2 text-[11px] text-amber-800 flex items-start gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
                          <span>
                            <strong>Partial Payment:</strong> Paying QR {actual.toLocaleString()}.
                            Remaining balance of <strong>QR {stillRemaining.toLocaleString()}</strong> will stay open for subsequent cash payments.
                          </span>
                        </div>
                      );
                    }
                    if (actual > remaining && remaining > 0) {
                      return (
                        <div className="rounded-md border border-blue-200 bg-blue-50/70 p-2 text-[11px] text-blue-800 flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-blue-600 flex-shrink-0" />
                          <span>Excess payment: QR {(actual - remaining).toLocaleString()} above remaining balance.</span>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {/* Remarks and Cashier */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold">Cash Collected By (Employee) *</Label>
                      <SearchableSelect
                        value={cashCollectorId}
                        onValueChange={(id) => {
                          const emp = collectors.find((c) => c.id === id);
                          setCashCollectorId(id);
                          setCashCollectorName(emp?.name || "");
                        }}
                        options={collectors.map((c) => ({ label: c.code ? `${c.name} (${c.code})` : c.name, value: c.id }))}
                        placeholder="Select employee..."
                        emptyText="No matching employee"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold">Remarks / Reason</Label>
                      <Input
                        className="h-8 text-xs"
                        placeholder="e.g. Cash received at counter, cheque returned"
                        value={cashNotes}
                        onChange={(e) => setCashNotes(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: Accounting & GL / SL Preview */}
              {cashStep === 2 && (
                <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
                  <div className="rounded-xl border border-purple-200 bg-purple-50/40 p-3.5 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      <AlertTriangle className="h-3.5 w-3.5 text-purple-600" />
                      General Ledger / Sub-Ledger (COA) Accounts Impacted
                    </div>

                    {/* 1. Cash Receipt Group */}
                    <div className="space-y-2">
                      <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                        Part 1: Cash Collection at Counter{(d => { const [y, m, dd] = String(d || "").slice(0, 10).split("-"); return y ? ` · Posting date ${dd}-${m}-${y}` : ""; })(cashReceiptDate || new Date().toISOString())}
                      </div>
                      {/* Debit Card: Cash In Hand */}
                      <div className="flex items-start gap-2.5 bg-background/95 rounded-lg px-3.5 py-2.5 border border-border/80 shadow-sm">
                        <div className="mt-0.5">
                          <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              Debit
                            </span>
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-200">
                              GL 12100
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                              Cash In Hand
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Physical cash collected at counter from tenant
                          </p>
                        </div>
                        <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                          QAR {(parseFloat(cashAmount) || Number(cashPdc.amount || 0)).toLocaleString()}
                        </div>
                      </div>

                      {/* Credit Card: Receivable - Unit Account */}
                      <div className="flex items-start gap-2.5 bg-background/95 rounded-lg px-3.5 py-2.5 border border-border/80 shadow-sm">
                        <div className="mt-0.5">
                          <ArrowDownLeft className="h-4 w-4 text-amber-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                              Credit
                            </span>
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                              GL 12413
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                              Receivable- Unit Account
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Tenant unit receivable offset &amp; settled
                          </p>
                        </div>
                        <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                          QAR {(parseFloat(cashAmount) || Number(cashPdc.amount || 0)).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {/* 2. Cheque Cancellation Reversal Group */}
                    <div className="space-y-2 pt-1 border-t border-purple-200/60">
                      <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                        Part 2: Original Cheque Cancellation &amp; Liability Reversal{(d => { const [y, m, dd] = String(d || "").slice(0, 10).split("-"); return y ? ` · Posting date ${dd}-${m}-${y}` : ""; })(cashReceiptDate || new Date().toISOString())}
                      </div>
                      {/* Discrepancy note for partial payments */}
                      {(() => {
                        const original = Number(cashPdc?.amount || 0);
                        const actual = parseFloat(cashAmount) || original;
                        const diff = original - actual;
                        if (diff > 0.01) {
                          return (
                            <div className="rounded-md border border-amber-200 bg-amber-50/70 p-2 text-[11px] text-amber-800 flex items-start gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 text-amber-600 flex-shrink-0" />
                              <span>
                                <strong>Partial Payment:</strong> QR {actual.toLocaleString()} collected vs QR {original.toLocaleString()} cheque.
                                The PDC liability reversal (21400 / 12900) posts for the <strong>cash amount only (QR {actual.toLocaleString()})</strong>.
                                Outstanding balance of QR {diff.toLocaleString()} remains in Tenant AR (12413).
                              </span>
                            </div>
                          );
                        }
                        return null;
                      })()}
                      {/* Debit Card: Customer PDC Liability Reversal */}
                      <div className="flex items-start gap-2.5 bg-background/95 rounded-lg px-3.5 py-2.5 border border-border/80 shadow-sm">
                        <div className="mt-0.5">
                          <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              Debit
                            </span>
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-200">
                              GL 21400
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                              Customer(PDC)- Unit Account
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Customer PDC liability reversed upon physical cheque return
                          </p>
                        </div>
                        <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                          QAR {(parseFloat(cashAmount) || Number(cashPdc?.amount || 0)).toLocaleString()}
                        </div>
                      </div>

                      {/* Credit Card: PDC In Hand Reversal */}
                      <div className="flex items-start gap-2.5 bg-background/95 rounded-lg px-3.5 py-2.5 border border-border/80 shadow-sm">
                        <div className="mt-0.5">
                          <ArrowDownLeft className="h-4 w-4 text-amber-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                              Credit
                            </span>
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-200">
                              GL 12900
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                              PDC in hand
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Physical cheque removed from holding custody
                          </p>
                        </div>
                        <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                          QAR {(parseFloat(cashAmount) || Number(cashPdc?.amount || 0)).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-muted-foreground border-t border-border/50 pt-2">
                      Cash received is debited to <strong>Cash In Hand (GL 12100001)</strong> and PDC in Hand is reversed. Cash remains in Cash In Hand until deposited to the bank.
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 border-t pt-2">
            <Button variant="outline" onClick={() => setCashModalOpen(false)} disabled={actionLoading}>
              Cancel
            </Button>
            {cashStep === 1 ? (
              <Button
                className="bg-purple-600 hover:bg-purple-700 text-white"
                onClick={() => setCashStep(2)}
                disabled={!cashAmount || parseFloat(cashAmount) <= 0}
              >
                Review Accounting Impact →
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setCashStep(1)} disabled={actionLoading}>
                  ← Back to Details
                </Button>
                <Button
                  className="bg-purple-600 hover:bg-purple-700 text-white"
                  onClick={executeConfirmedCashReplacement}
                  disabled={actionLoading || !cashAmount || parseFloat(cashAmount) <= 0}
                >
                  {actionLoading ? <><Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> Recording Cash &amp; GL…</> : "Confirm Cash & Post GL"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── BANK TRANSFER SETTLEMENT & CHEQUE CANCELLATION MODAL (2-STEP STEPPER) ────────── */}
      <Dialog open={bankTransferModalOpen} onOpenChange={setBankTransferModalOpen}>
        <DialogContent className="sm:max-w-[640px] p-0 overflow-hidden rounded-2xl border shadow-2xl bg-background">
          {/* Header & Stepper */}
          <div className="bg-gradient-to-r from-blue-600/10 via-blue-500/5 to-transparent border-b px-6 pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 flex-shrink-0">
                <ArrowRightLeft className="h-5 w-5" />
              </div>
              <div className="flex-1 min-w-0">
                <DialogTitle className="text-base font-bold text-foreground">
                  Bank Transfer in Place of Cheque
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Settle PDC balance directly via company bank transfer and release cheque custody.
                </DialogDescription>
              </div>
            </div>

            {/* Stepper Tabs Bar */}
            <div className="flex items-center gap-2 mt-4 text-xs">
              <button
                type="button"
                onClick={() => setBankTransferStep(1)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                  bankTransferStep === 1
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-muted/70 text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className={`h-4 w-4 rounded-full text-[10px] flex items-center justify-center font-bold ${bankTransferStep === 1 ? "bg-white/20 text-white" : "bg-muted-foreground/20 text-muted-foreground"}`}>1</span>
                Transfer &amp; Bank Details
              </button>
              <button
                type="button"
                onClick={() => {
                  if (bankTransferAmount && parseFloat(bankTransferAmount) > 0) setBankTransferStep(2);
                }}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                  bankTransferStep === 2
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-muted/70 text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className={`h-4 w-4 rounded-full text-[10px] flex items-center justify-center font-bold ${bankTransferStep === 2 ? "bg-white/20 text-white" : "bg-muted-foreground/20 text-muted-foreground"}`}>2</span>
                GL Accounting Impact
              </button>
            </div>
          </div>

          {bankTransferPdc && (
            <div className="px-6 py-4 space-y-4 max-h-[68vh] overflow-y-auto text-xs">
              {/* STEP 1: Transfer details */}
              {bankTransferStep === 1 && (
                <div className="space-y-3.5">
                  {/* Cheque Summary Card */}
                  <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between pb-2 border-b border-border/60">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono text-xs font-bold border-blue-300 bg-blue-50/70 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                          Cheque #{bankTransferPdc.cheque_number}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px] font-semibold">
                          {bankTransferPdc.status || "In Hand"}
                        </Badge>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground block">Cheque Amount</span>
                        <span className="font-mono font-extrabold text-base text-foreground">
                          QAR {Number(bankTransferPdc.amount || 0).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="space-y-0.5">
                        <span className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
                          <User className="h-3 w-3 text-muted-foreground" /> Customer / Tenant
                        </span>
                        <p className="font-semibold text-foreground truncate">{bankTransferPdc.tenant_name || "—"}</p>
                      </div>
                      <div className="space-y-0.5">
                        <span className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
                          <Building className="h-3 w-3 text-muted-foreground" /> Property &amp; Unit
                        </span>
                        <p className="font-semibold text-foreground truncate">{bankTransferPdc.property_name || "—"} • {bankTransferPdc.unit_ref || "—"}</p>
                      </div>
                    </div>

                    {bankTransferPdc.paid_amount != null && bankTransferPdc.paid_amount > 0 && (
                      <div className="mt-1 pt-2 border-t border-border/50 flex items-center justify-between text-xs bg-amber-50/60 dark:bg-amber-950/30 -mx-3.5 -mb-3.5 px-3.5 py-2 rounded-b-xl">
                        <span className="text-amber-800 dark:text-amber-300 font-medium text-[11px]">
                          Previously Settled: <strong className="font-mono font-bold">QAR {Number(bankTransferPdc.paid_amount).toLocaleString()}</strong>
                        </span>
                        <span className="text-amber-900 dark:text-amber-200 font-bold text-[11px]">
                          Balance Due: <strong className="font-mono text-xs">QAR {Math.max(0, Number(bankTransferPdc.amount || 0) - Number(bankTransferPdc.paid_amount)).toLocaleString()}</strong>
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Transfer Amount & Settlement Date */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-foreground">
                        Transfer Amount (QAR) <span className="text-destructive">*</span>
                      </Label>
                      <div className="relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">QAR</span>
                        <Input
                          type="number"
                          step="0.01"
                          className="h-9 pl-12 text-sm font-mono font-bold"
                          placeholder="0.00"
                          value={bankTransferAmount}
                          onChange={(e) => setBankTransferAmount(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-foreground">Transfer / Value Date</Label>
                      <Input
                        type="date"
                        className="h-9 text-xs"
                        value={bankTransferDate}
                        onChange={(e) => setBankTransferDate(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Settlement Status Alert */}
                  {(() => {
                    const original = Number(bankTransferPdc.amount || 0);
                    const alreadyPaid = Number(bankTransferPdc.paid_amount || 0);
                    const remaining = Math.max(0, original - alreadyPaid);
                    const actual = parseFloat(bankTransferAmount) || 0;

                    if (actual === remaining && remaining > 0) {
                      return (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 dark:bg-emerald-950/30 p-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                          <span>This transfer of <strong>QAR {actual.toLocaleString()}</strong> will <strong>fully settle</strong> the cheque. PDC will be cancelled &amp; custody released.</span>
                        </div>
                      );
                    }
                    if (actual < remaining && actual > 0) {
                      const stillRemaining = remaining - actual;
                      return (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 p-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                          <AlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
                          <span>
                            <strong>Partial Settlement:</strong> Transferring <strong>QAR {actual.toLocaleString()}</strong>.
                            Remaining balance of <strong>QAR {stillRemaining.toLocaleString()}</strong> will stay open.
                          </span>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {/* Destination Bank Account Selection Dropdown */}
                  {(() => {
                    const displayAccounts = (bankAccounts && bankAccounts.length > 0 ? bankAccounts : DEFAULT_COMPANY_BANK_ACCOUNTS)
                      .filter(a => a.status !== 'Inactive' && a.status !== 'inactive');
                    const selectedBank = displayAccounts.find(b => b.id === bankTransferBankAccountId) || displayAccounts[0];

                    return (
                      <div className="space-y-2">
                        <Label className="text-xs font-semibold text-foreground">
                          Receiving Company Bank Account <span className="text-destructive">*</span>
                        </Label>

                        <Select
                          value={selectedBank?.id || bankTransferBankAccountId}
                          onValueChange={(val) => setBankTransferBankAccountId(val)}
                        >
                          <SelectTrigger className="h-10 text-xs bg-background border-border shadow-xs hover:border-blue-400 focus:ring-2 focus:ring-blue-500/20 transition-all">
                            <SelectValue placeholder="Select Destination Bank Account">
                              {selectedBank ? `${selectedBank.bankName} – ${selectedBank.accountTitle} (A/C: ${selectedBank.accountNumber})` : undefined}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent className="max-h-60">
                            {displayAccounts.map((b) => (
                              <SelectItem key={b.id} value={b.id} className="text-xs py-2 cursor-pointer">
                                <div className="flex items-center justify-between w-full gap-3">
                                  <div className="flex flex-col text-left">
                                    <span className="font-semibold text-foreground">{b.bankName} – {b.accountTitle}</span>
                                    <span className="text-[11px] text-muted-foreground font-mono">A/C: {b.accountNumber}</span>
                                  </div>
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 border border-blue-200 flex-shrink-0 ml-auto">
                                    GL {b.glCode}
                                  </span>
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {/* Active Bank Account Details Chip */}
                        {selectedBank && (
                          <div className="text-[11px] text-muted-foreground bg-muted/40 rounded-lg px-3 py-2 border border-border/60 flex items-center justify-between flex-wrap gap-2">
                            <span>IBAN: <strong className="font-mono text-foreground">{selectedBank.iban || "—"}</strong></span>
                            <span>Branch: <strong className="text-foreground">{selectedBank.branch || "Main"}</strong></span>
                            <span>GL Name: <strong className="text-blue-700 dark:text-blue-300 font-semibold">{selectedBank.glName || selectedBank.accountTitle}</strong></span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Wire Reference & Remitting Bank */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-foreground">Wire / Transaction Ref (UTR / Trans #)</Label>
                      <Input
                        className="h-9 text-xs font-mono"
                        placeholder="e.g. UTR-2026-98124"
                        value={bankTransferRef}
                        onChange={(e) => setBankTransferRef(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-foreground">Tenant's Remitting Bank</Label>
                      <Input
                        className="h-9 text-xs"
                        placeholder="e.g. Qatar National Bank (QNB)"
                        value={bankTransferRemittingBank}
                        onChange={(e) => setBankTransferRemittingBank(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Remarks / Reason */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-foreground">Remarks / Transfer Notes</Label>
                    <Input
                      className="h-9 text-xs"
                      placeholder="e.g. Tenant paid rent via online transfer, original cheque cancelled"
                      value={bankTransferNotes}
                      onChange={(e) => setBankTransferNotes(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {/* STEP 2: Accounting & GL Impact */}
              {bankTransferStep === 2 && (
                <div className="space-y-3 pr-1">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-3.5">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                      <AlertTriangle className="h-4 w-4 text-blue-600 flex-shrink-0" />
                      General Ledger &amp; Sub-Ledger (COA) Accounts Impacted
                    </div>

                    {/* Part 1: Direct Bank Receipt Group */}
                    {(() => {
                      const displayAccounts = (bankAccounts && bankAccounts.length > 0 ? bankAccounts : DEFAULT_COMPANY_BANK_ACCOUNTS)
                        .filter(a => a.status !== 'Inactive' && a.status !== 'inactive');
                      const sel = displayAccounts.find(b => b.id === bankTransferBankAccountId) || displayAccounts[0];
                      const confirmedAmt = parseFloat(bankTransferAmount) || Number(bankTransferPdc.amount || 0);

                      return (
                        <div className="space-y-2">
                          <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                            Part 1: Electronic Bank Receipt Voucher{(d => { const [y, m, dd] = String(d || "").slice(0, 10).split("-"); return y ? ` · Posting date ${dd}-${m}-${y}` : ""; })(bankTransferDate || new Date().toISOString())}
                          </div>
                          {/* Debit Card: Receiving Bank Account */}
                          <div className="flex items-start gap-2.5 bg-background rounded-xl px-3.5 py-2.5 border border-border shadow-sm">
                            <div className="mt-0.5">
                              <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                  Debit
                                </span>
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-200">
                                  GL {sel.glCode}
                                </span>
                                <span className="text-xs font-semibold text-foreground">
                                  {sel.accountTitle}
                                </span>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                Funds received directly into {sel.bankName} (A/C: {sel.accountNumber})
                              </p>
                            </div>
                            <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                              QAR {confirmedAmt.toLocaleString()}
                            </div>
                          </div>

                          {/* Credit Card: Receivable - Unit Account */}
                          <div className="flex items-start gap-2.5 bg-background rounded-xl px-3.5 py-2.5 border border-border shadow-sm">
                            <div className="mt-0.5">
                              <ArrowDownLeft className="h-4 w-4 text-amber-600" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                  Credit
                                </span>
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-200">
                                  GL 12413
                                </span>
                                <span className="text-xs font-semibold text-foreground">
                                  Receivable - Unit Account
                                </span>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                Tenant unit receivable offset &amp; cleared
                              </p>
                            </div>
                            <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                              QAR {confirmedAmt.toLocaleString()}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Part 2: Cheque Cancellation Reversal Group */}
                    {(() => {
                      const confirmedAmt = parseFloat(bankTransferAmount) || Number(bankTransferPdc.amount || 0);

                      return (
                        <div className="space-y-2 pt-2 border-t border-blue-200/60 dark:border-blue-900/40">
                          <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                            Part 2: Original Cheque Cancellation &amp; Custody Reversal{(d => { const [y, m, dd] = String(d || "").slice(0, 10).split("-"); return y ? ` · Posting date ${dd}-${m}-${y}` : ""; })(bankTransferDate || new Date().toISOString())}
                          </div>

                          {/* Debit Card: Customer PDC Liability Reversal */}
                          <div className="flex items-start gap-2.5 bg-background rounded-xl px-3.5 py-2.5 border border-border shadow-sm">
                            <div className="mt-0.5">
                              <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                  Debit
                                </span>
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 border border-red-200">
                                  GL 21400
                                </span>
                                <span className="text-xs font-semibold text-foreground">
                                  Customer(PDC) - Unit Account
                                </span>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                Customer PDC liability cancelled upon bank transfer settlement
                              </p>
                            </div>
                            <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                              QAR {confirmedAmt.toLocaleString()}
                            </div>
                          </div>

                          {/* Credit Card: PDC In Hand Reversal */}
                          <div className="flex items-start gap-2.5 bg-background rounded-xl px-3.5 py-2.5 border border-border shadow-sm">
                            <div className="mt-0.5">
                              <ArrowDownLeft className="h-4 w-4 text-amber-600" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                  Credit
                                </span>
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 border border-red-200">
                                  GL 12900
                                </span>
                                <span className="text-xs font-semibold text-foreground">
                                  PDC in Hand
                                </span>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                Physical cheque removed from custody and marked cancelled
                              </p>
                            </div>
                            <div className="text-xs font-mono font-bold tabular-nums text-foreground">
                              QAR {confirmedAmt.toLocaleString()}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="text-[11px] text-muted-foreground border-t border-border/50 pt-2">
                      Posting this transfer will automatically create General Ledger vouchers, update your Bank Account balances, and refresh Finance Reports (Trial Balance, Balance Sheet, Cash &amp; Bank Book).
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="bg-muted/30 border-t px-6 py-3 flex items-center justify-end gap-2.5">
            <Button variant="outline" onClick={() => setBankTransferModalOpen(false)} disabled={actionLoading}>
              Cancel
            </Button>
            {bankTransferStep === 1 ? (
              <Button
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                onClick={() => setBankTransferStep(2)}
                disabled={!bankTransferAmount || parseFloat(bankTransferAmount) <= 0}
              >
                Review Accounting Impact →
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setBankTransferStep(1)} disabled={actionLoading}>
                  ← Back to Details
                </Button>
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  onClick={executeConfirmedBankTransfer}
                  disabled={actionLoading || !bankTransferAmount || parseFloat(bankTransferAmount) <= 0}
                >
                  {actionLoading ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Recording Transfer &amp; GL…</> : "Confirm Transfer & Post GL"}
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── MANAGE / ADD / UPDATE COMPANY BANK ACCOUNT MODAL ────────────────── */}
      <Dialog open={manageBankModalOpen} onOpenChange={setManageBankModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <Building className="h-5 w-5 text-primary" />
              {bankEditMode === "add" ? "Add Company Bank Account" : "Update Bank Account & GL Mapping"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Manage bank account details, IBAN, Swift code, and General Ledger mapping for electronic receipts.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1 text-xs">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Bank Name *</Label>
              <Input
                className="h-8 text-xs"
                placeholder="e.g. Commercial Bank of Qatar (CBQ)"
                value={bankForm.bankName}
                onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Account Title / Purpose *</Label>
              <Input
                className="h-8 text-xs"
                placeholder="e.g. CBQ Main Operating Account"
                value={bankForm.accountTitle}
                onChange={(e) => setBankForm({ ...bankForm, accountTitle: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Account Number *</Label>
                <Input
                  className="h-8 text-xs font-mono"
                  placeholder="e.g. 4060692533001"
                  value={bankForm.accountNumber}
                  onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">IBAN</Label>
                <Input
                  className="h-8 text-xs font-mono"
                  placeholder="e.g. QA40CBQK..."
                  value={bankForm.iban}
                  onChange={(e) => setBankForm({ ...bankForm, iban: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">GL Account Code *</Label>
                <Input
                  className="h-8 text-xs font-mono font-bold text-blue-700"
                  placeholder="e.g. 12000001"
                  value={bankForm.glCode}
                  onChange={(e) => setBankForm({ ...bankForm, glCode: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Swift / BIC Code</Label>
                <Input
                  className="h-8 text-xs font-mono"
                  placeholder="e.g. CBQKQAQA"
                  value={bankForm.swiftCode || ""}
                  onChange={(e) => setBankForm({ ...bankForm, swiftCode: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Branch Name</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="e.g. Grand Hamad Main Branch"
                  value={bankForm.branch || ""}
                  onChange={(e) => setBankForm({ ...bankForm, branch: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Currency</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="QAR"
                  value={bankForm.currency || "QAR"}
                  onChange={(e) => setBankForm({ ...bankForm, currency: e.target.value })}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 border-t pt-2">
            <Button variant="outline" onClick={() => setManageBankModalOpen(false)}>
              Cancel
            </Button>
            <Button className="bg-primary text-primary-foreground" onClick={() => void runSave(handleSaveBankDetails)}>
              Save Bank Details
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── MULTI-RECEIPT GENERATION & VIEWER MODAL ───────────────────────── */}
      <Dialog open={receiptHistoryOpen} onOpenChange={setReceiptHistoryOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-6">
          {receiptHistoryPdc && (() => {
            const chq = String(receiptHistoryPdc.cheque_number || receiptHistoryPdc.id);
            const originalAmt = Number(receiptHistoryPdc.amount) || 0;
            const paidAmt = Number(receiptHistoryPdc.paid_amount) || 0;
            const remainingDue = Math.max(0, originalAmt - paidAmt);
            const list = receiptHistory[chq] || [];
            const activeReceipt = list[receiptHistoryIndex] || list[list.length - 1] || null;
            const pctPaid = Math.min(100, Math.round((paidAmt / (originalAmt || 1)) * 100));

            return (
              <div className="space-y-5">
                <DialogHeader className="border-b pb-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
                        <Receipt className="h-5 w-5 text-purple-600" />
                        Cash Receipts Statement – Cheque #{chq}
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                        {receiptHistoryPdc.tenant_name || "Tenant"} • {receiptHistoryPdc.property_name || "Property"} – Unit {receiptHistoryPdc.unit_ref || "Unit"}
                      </DialogDescription>
                    </div>
                    <Badge
                      className={
                        receiptHistoryPdc.status === "Replaced" || remainingDue <= 0.01
                          ? "bg-emerald-100 text-emerald-800 border-emerald-300 font-semibold"
                          : "bg-amber-100 text-amber-800 border-amber-300 font-semibold"
                      }
                    >
                      {receiptHistoryPdc.status === "Replaced" || remainingDue <= 0.01 ? "Fully Settled" : "Partial Cash"}
                    </Badge>
                  </div>
                </DialogHeader>

                {/* ── Summary Cards & Progress ────────────────────────────── */}
                <div className="bg-muted/40 rounded-xl p-4 border border-border/70 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-background rounded-lg p-3 border border-border/60">
                      <div className="text-[11px] font-medium text-muted-foreground">Original Cheque Amount</div>
                      <div className="text-base font-bold font-mono text-foreground mt-0.5">
                        QAR {originalAmt.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-background rounded-lg p-3 border border-purple-200 dark:border-purple-900/40">
                      <div className="text-[11px] font-medium text-purple-700 dark:text-purple-400">Total Cash Received</div>
                      <div className="text-base font-bold font-mono text-purple-700 dark:text-purple-300 mt-0.5">
                        QAR {paidAmt.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-background rounded-lg p-3 border border-amber-200 dark:border-amber-900/40">
                      <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">Remaining Balance Due</div>
                      <div className="text-base font-bold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                        QAR {remainingDue.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  {/* Visual Progress Bar */}
                  <div>
                    <div className="flex justify-between text-[11px] font-medium mb-1">
                      <span className="text-muted-foreground">Settlement Progress ({list.length} Receipt{list.length === 1 ? '' : 's'} Generated)</span>
                      <span className="font-mono font-bold text-foreground">{pctPaid}%</span>
                    </div>
                    <div className="w-full h-2 bg-secondary rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-purple-600 to-emerald-500 rounded-full transition-all duration-300"
                        style={{ width: `${pctPaid}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* ── Receipts Tab Selector / Timeline ─────────────────────── */}
                <div>
                  <div className="text-xs font-semibold text-foreground mb-2 flex items-center justify-between">
                    <span>Generated Payment Receipts ({list.length})</span>
                    {remainingDue > 0.01 && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs border-purple-400 text-purple-700 hover:bg-purple-50 gap-1"
                          onClick={() => {
                            setReceiptHistoryOpen(false);
                            openCashModal(receiptHistoryPdc);
                          }}
                        >
                          <Plus className="h-3 w-3" /> Cash Instalment
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs border-blue-400 text-blue-700 hover:bg-blue-50 gap-1"
                          onClick={() => {
                            setReceiptHistoryOpen(false);
                            openBankTransferModal(receiptHistoryPdc);
                          }}
                        >
                          <ArrowRightLeft className="h-3 w-3" /> Bank Transfer
                        </Button>
                      </div>
                    )}
                  </div>

                  {list.length === 0 ? (
                    <div className="text-center py-6 border border-dashed rounded-lg text-muted-foreground text-xs">
                      No standalone cash receipts generated yet for this cheque.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {list.map((r, idx) => {
                        const isSelected = idx === receiptHistoryIndex;
                        return (
                          <button
                            key={r.receiptNo || idx}
                            type="button"
                            onClick={() => setReceiptHistoryIndex(idx)}
                            className={`p-3 rounded-lg border text-left transition-all relative ${
                              isSelected
                                ? "bg-purple-50/70 dark:bg-purple-950/30 border-purple-500 shadow-sm ring-1 ring-purple-500"
                                : "bg-card hover:bg-muted/40 border-border"
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300">
                                Instalment #{idx + 1}
                              </span>
                              <span className="text-[10px] font-mono text-muted-foreground">
                                {showDate(r.date)}
                              </span>
                            </div>
                            <div className="text-sm font-mono font-bold text-foreground">
                              QAR {(r.totalCollected || r.monthlyRent || 0).toLocaleString()}
                            </div>
                            <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                              {r.receiptNo}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* ── Active Receipt Detailed Preview ───────────────────────── */}
                {activeReceipt && (
                  <div className="border rounded-xl p-4 bg-card shadow-sm space-y-3">
                    <div className="flex items-center justify-between border-b pb-2">
                      <div>
                        <div className="text-xs font-bold text-foreground">
                          Receipt #{activeReceipt.receiptNo}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Issued on {showDate(activeReceipt.date)} • Cashier: {activeReceipt.cashierName || "Finance Department"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          className="h-7 text-xs bg-purple-600 hover:bg-purple-700 text-white gap-1"
                          onClick={() => {
                            setReceiptData(activeReceipt);
                            setReceiptOpen(true);
                          }}
                        >
                          <Receipt className="h-3 w-3" /> View &amp; Print Full Receipt
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="bg-muted/30 p-2.5 rounded border">
                        <span className="text-[10px] text-muted-foreground block">Instalment Amount</span>
                        <strong className="font-mono text-foreground text-sm">
                          QAR {(activeReceipt.totalCollected || activeReceipt.monthlyRent || 0).toLocaleString()}
                        </strong>
                      </div>
                      <div className="bg-muted/30 p-2.5 rounded border">
                        <span className="text-[10px] text-muted-foreground block">Mode</span>
                        <span className="font-medium text-foreground">{activeReceipt.depositMode}</span>
                      </div>
                      <div className="bg-muted/30 p-2.5 rounded border">
                        <span className="text-[10px] text-muted-foreground block">Tenant</span>
                        <span className="font-medium text-foreground truncate block">{activeReceipt.tenantName}</span>
                      </div>
                      <div className="bg-muted/30 p-2.5 rounded border">
                        <span className="text-[10px] text-muted-foreground block">Property / Unit</span>
                        <span className="font-medium text-foreground">{activeReceipt.unitRef}</span>
                      </div>
                    </div>

                    {activeReceipt.notes && (
                      <div className="text-[11px] bg-muted/40 p-2.5 rounded border text-muted-foreground italic">
                        {activeReceipt.notes}
                      </div>
                    )}
                  </div>
                )}

                <DialogFooter className="gap-2 border-t pt-3">
                  <Button variant="outline" onClick={() => setReceiptHistoryOpen(false)}>
                    Close
                  </Button>
                  {remainingDue > 0.01 && (
                    <Button
                      className="bg-purple-600 hover:bg-purple-700 text-white gap-1"
                      onClick={() => {
                        setReceiptHistoryOpen(false);
                        openCashModal(receiptHistoryPdc);
                      }}
                    >
                      <Banknote className="h-3.5 w-3.5" /> Collect Remaining QAR {remainingDue.toLocaleString()}
                    </Button>
                  )}
                </DialogFooter>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ── GL CONFIRMATION MODAL ──────────────────────────────────────────── */}
      <GlConfirmModal
        open={glConfirmOpen}
        config={glConfig}
        amount={Number(pendingActionPdc?.amount) || 0}
        loading={actionLoading}
        cancelReason={cancelReason}
        onCancelReasonChange={setCancelReason}
        dishonorReason={dishonorReason}
        onDishonorReasonChange={setDishonorReason}
        bankAccounts={bankAccounts}
        selectedBankAccountId={selectedBankAccountId}
        onBankAccountIdChange={setSelectedBankAccountId}
        lockedBankAccountId={lockedBankAccountId}
        depositSlipNo={depositSlipNo}
        onDepositSlipNoChange={setDepositSlipNo}
        depositDate={depositDate}
        onDepositDateChange={setDepositDate}
        onConfirm={executeConfirmedAction}
        onCancel={() => { setGlConfirmOpen(false); setPendingActionPdc(null); setPendingAction(null); }}
      />

      <ReceiptModal open={receiptOpen} onOpenChange={setReceiptOpen} data={receiptData} />
    </div>
  );
}
