import { runSave } from "@/lib/api-client";
import { showDate } from "@/lib/date-utils";
import { useState, useEffect, useMemo, useRef } from "react";
import { useGlAccountOptions } from "@/lib/finance/gl-account-options";
import { postVoucher } from "@/lib/finance/posting-engine";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Receipt, Banknote, AlertTriangle, CheckCircle2, Building, Building2, User, Home, Calendar, Search, ArrowUpDown, Filter, Hash, Info, Loader2, Plus, ShieldCheck, ArrowDownLeft, ArrowUpRight, BookmarkCheck, Landmark } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { settleDeposit, collectSecurityDeposit } from "@/lib/finance/depositService";
import { useAppData } from "@/lib/app-data-context";
import { useFinanceStore } from "@/lib/finance/finance-store";
import { ReceiptModal, type TenantReceiptDetails } from "@/components/receipt-modal";
import { HrmsApi } from "@/lib/hrmsService";
import { leaseOfDeposit } from "@/lib/deposit-lease";

const PAGE_SIZE = 20;

export interface DepositRecord {
  id: string | number;
  leaseId?: string;
  deposit_type: string;
  coa_account_code: string;
  amount: number;
  status: "Refundable" | "Settled" | "Active";
  deduction_amount?: number;
  refund_amount?: number;
  settled_at?: string;
  property_name?: string;
  unit_ref?: string;
  tenant_name?: string;
  lease_start_date?: string;
  lease_end_date?: string;
  monthly_rent?: number;
  total_contract_rent?: number;
  created_at?: string;
  receipt_no?: string;
  category?: "Reservation Advance" | "Qatar Cool" | "Kahramaa" | "Service Fee" | "Guarantee Cheque" | "Unclaimed Deposit" | "Unit Deposit";
}



// ── Helper to normalize deposit category for signature matching ────────────────
function getDepositTypeKey(type: string): string {
  const t = (type || "").toLowerCase();
  if (t.includes("kahramaa") || t.includes("utility")) return "kahramaa";
  if (t.includes("qatar cool") || t.includes("cool")) return "qatar_cool";
  if (t.includes("reservation")) return "reservation";
  if (t.includes("service fee") || t.includes("key")) return "service_fee";
  if (t.includes("guarantee")) return "guarantee";
  if (t.includes("unclaimed")) return "unclaimed";
  return "security";
}

function getDepositSignature(d: Partial<DepositRecord>): string {
  const typeKey = getDepositTypeKey(d.deposit_type || d.coa_account_code || "");
  const leaseKey = d.leaseId ? String(d.leaseId).trim().toLowerCase() : "";
  const tenantKey = (d.tenant_name || "").toLowerCase().trim();
  const unitKey = (d.unit_ref || "").toLowerCase().trim();
  return `${leaseKey || `${unitKey}_${tenantKey}`}_${typeKey}`;
}

// ── Standard Default Refundable Deposits Seed Data (GL 21100) ──────────────────
const DEFAULT_GL21100_DEPOSITS: DepositRecord[] = [];

// ── Settle & Refund Modal (Compact 2-Column Layout) ───────────────────────────
function SettleRefundModal({
  open, deposit, deductions, onDeductionsChange, paymentMethod, onPaymentMethodChange, bankGlCode, onBankGlCodeChange, onConfirm, onCancel, loading,
}: {
  open: boolean;
  deposit: DepositRecord | null;
  deductions: string;
  onDeductionsChange: (v: string) => void;
  paymentMethod: "BANK" | "CASH";
  onPaymentMethodChange: (v: "BANK" | "CASH") => void;
  bankGlCode: string;
  onBankGlCodeChange: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  loading: boolean;
}) {
  const { bank: bankOptions } = useGlAccountOptions();
  const [kahramaaGate, setKahramaaGate] = useState<"verified" | "deduct" | "pending">("pending");
  const [kahramaaCertNo, setKahramaaCertNo] = useState<string>("");

  const disbursingOptions = useMemo(() => {
    if (paymentMethod === "CASH") {
      return [
        { code: "12100001", name: "12100001 - Cash In Hand" },
        { code: "12100002", name: "12100002 - Petty Cash" },
      ];
    }
    return bankOptions.length > 0
      ? bankOptions
      : [
          { code: "12000001", name: "12000001 - Bank" },
          { code: "12000002", name: "12000002 - CBQ Bank" },
        ];
  }, [paymentMethod, bankOptions]);

  useEffect(() => {
    if (!disbursingOptions.some((o) => o.code === bankGlCode) && disbursingOptions[0]) {
      onBankGlCodeChange(disbursingOptions[0].code);
    }
  }, [disbursingOptions, bankGlCode, onBankGlCodeChange]);

  if (!deposit) return null;
  const grossDeposit = Number(deposit.amount) || 0;
  const deductionAmt = parseFloat(deductions) || 0;
  const refund = Math.max(0, grossDeposit - deductionAmt);
  const isOverDeduction = deductionAmt > grossDeposit;
  const selectedBankLabel = disbursingOptions.find((o) => o.code === bankGlCode)?.name || bankGlCode || "12000001 - Bank";

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onCancel(); }}>
      <DialogContent className="max-w-2xl p-5 gap-3.5 max-h-[90vh] overflow-y-auto">
        <DialogHeader className="space-y-1 pb-1.5 border-b">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400">
                <Banknote className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold leading-tight">Settle &amp; Refund Deposit (3-Line Entry)</DialogTitle>
                <p className="text-[11px] text-muted-foreground mt-0.5">{deposit.deposit_type} &bull; Security Deposit Liability</p>
              </div>
            </div>
            <Badge variant="outline" className="text-[11px] font-mono text-emerald-700 bg-emerald-50 border-emerald-300 font-bold px-2 py-0.5">
              QAR {grossDeposit.toLocaleString()}
            </Badge>
          </div>
        </DialogHeader>

        {/* 2-Column Balanced Compact Layout */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Left Column: Premise Context, Deductions & Disbursing Account */}
          <div className="space-y-3">
            <div className="rounded-lg border bg-muted/30 p-2.5 space-y-1.5 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground flex items-center gap-1"><User className="h-3 w-3" /> Tenant:</span>
                <span className="font-semibold text-foreground truncate max-w-[170px]">{deposit.tenant_name || "—"}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground flex items-center gap-1"><Building2 className="h-3 w-3" /> Unit / Prop:</span>
                <span className="font-semibold text-foreground truncate max-w-[170px]">{deposit.unit_ref || "—"} ({deposit.property_name || "—"})</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground flex items-center gap-1"><Hash className="h-3 w-3" /> Deposit GL:</span>
                <span className="font-mono text-[10px] text-muted-foreground truncate max-w-[170px]" title={deposit.coa_account_code}>
                  {deposit.coa_account_code}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="deduction-amount" className="text-xs font-semibold">
                  Approved Deductions (Damage / Other Income)
                </Label>
                <span className="text-[10px] text-muted-foreground">0 for 100% refund</span>
              </div>
              <Input
                id="deduction-amount"
                type="number"
                min="0"
                max={grossDeposit}
                step="0.01"
                value={deductions}
                onChange={(e) => onDeductionsChange(e.target.value)}
                placeholder="0.00"
                className={`h-9 font-mono text-right text-sm ${isOverDeduction ? "border-red-500 focus-visible:ring-red-500" : ""}`}
              />
              {isOverDeduction ? (
                <p className="text-[11px] text-red-600 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3 shrink-0" /> Exceeds gross deposit of QAR {grossDeposit.toLocaleString()}
                </p>
              ) : (
                <p className="text-[10px] text-muted-foreground">
                  Deductions credit Other Income - Damages (GL 41201003)
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Refund Method</Label>
                <Select value={paymentMethod} onValueChange={(v: "BANK" | "CASH") => onPaymentMethodChange(v)}>
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BANK">Bank Transfer / Cheque</SelectItem>
                    <SelectItem value="CASH">Cash Payout</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Refund From Account</Label>
                <Select value={bankGlCode} onValueChange={onBankGlCodeChange}>
                  <SelectTrigger className="h-8 text-xs font-mono bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {disbursingOptions.map((opt) => (
                      <SelectItem key={opt.code} value={opt.code} className="text-xs font-mono">
                        {opt.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Right Column: Live Settlement Breakdown & GL Postings */}
          <div className="space-y-3">
            <div className="rounded-lg border p-2.5 bg-card space-y-1.5 text-xs">
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Settlement Breakdown</p>
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Gross Deposit:</span>
                  <span className="font-mono font-medium">QAR {grossDeposit.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground text-red-600">Approved Deductions:</span>
                  <span className={`font-mono font-medium ${deductionAmt > 0 ? "text-red-600" : "text-muted-foreground"}`}>
                    {deductionAmt > 0 ? `− QAR ${deductionAmt.toLocaleString()}` : "QAR 0"}
                  </span>
                </div>
                <div className="h-px bg-border my-0.5" />
                <div className="flex justify-between items-center pt-0.5">
                  <span className="font-semibold text-foreground">Net Refund Paid:</span>
                  <span className={`font-mono text-base font-bold ${refund > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600"}`}>
                    QAR {refund.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/40 p-2.5 text-[11px] space-y-1">
              <p className="font-semibold text-blue-800 dark:text-blue-300 text-[10px] uppercase tracking-wider">Double-Entry GL Output (Single Atomic Voucher)</p>
              <p className="text-blue-700 dark:text-blue-300 font-mono text-[10px]">
                DR {deposit.coa_account_code || "21500001"} Security Deposit &rarr; QAR {grossDeposit.toLocaleString()}
              </p>
              {deductionAmt > 0 && (
                <p className="text-amber-700 dark:text-amber-300 font-mono text-[10px]">
                  CR 41201003 Other Income - Damages &rarr; QAR {deductionAmt.toLocaleString()}
                </p>
              )}
              {refund > 0 && (
                <p className="text-emerald-700 dark:text-emerald-300 font-mono text-[10px]">
                  CR {selectedBankLabel} &rarr; QAR {refund.toLocaleString()}
                </p>
              )}
            </div>
          </div>
        </div>

            {/* Official Qatar Kahramaa Clearance Certificate Gate */}
            <div className="rounded-lg border p-2.5 bg-amber-500/5 border-amber-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                  Kahramaa Final Clearance Gate (شهادة براءة ذمة)
                </span>
                <Badge
                  variant="outline"
                  className={`text-[10px] font-bold ${
                    kahramaaGate === "verified"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                      : kahramaaGate === "deduct"
                      ? "bg-blue-50 text-blue-700 border-blue-300"
                      : "bg-red-50 text-red-700 border-red-300"
                  }`}
                >
                  {kahramaaGate === "verified" ? "Gate Passed" : kahramaaGate === "deduct" ? "Direct Utility Deduction" : "Gate Blocked (Pending)"}
                </Badge>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Clearance Compliance Status</Label>
                <Select value={kahramaaGate} onValueChange={(v: any) => setKahramaaGate(v)}>
                  <SelectTrigger className="h-7 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="verified">Verified: Final Clearance Certificate Attached</SelectItem>
                    <SelectItem value="deduct">Deduct: Landlord Settles Kahramaa Bill from Deposit</SelectItem>
                    <SelectItem value="pending">Pending: Awaiting Certificate from Tenant (Refund Blocked)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {kahramaaGate === "verified" && (
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Kahramaa Clearance Certificate #</Label>
                  <Input
                    className="h-7 text-xs font-mono bg-background"
                    placeholder="e.g. KHM-CLR-2026-9021"
                    value={kahramaaCertNo}
                    onChange={(e) => setKahramaaCertNo(e.target.value)}
                  />
                </div>
              )}

              {kahramaaGate === "pending" && (
                <div className="p-2 rounded bg-red-500/10 border border-red-500/20 text-[10px] text-red-700 dark:text-red-400 flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>Mandatory Gate: Security deposit cannot be disbursed until tenant provides official Kahramaa Final Clearance Certificate or agrees to bill deduction.</span>
                </div>
              )}
            </div>
        <DialogFooter className="pt-2 border-t flex-row justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={onConfirm}
            disabled={loading || isOverDeduction || kahramaaGate === "pending"}
            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {loading ? "Syncing DB & Settling…" : "Confirm Settlement & Refund"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Deposits & Guarantees Component ──────────────────────────────────────────
export function DepositsGuarantees() {
  const {
    vouchers: sharedVouchers,
    setVouchers: setSharedVouchers,
    leases,
    reservations,
    setReservations,
    units,
    setUnits,
  } = useAppData();
  const {
    addVoucher: addFinanceStoreVoucher,
    addReceivableInvoice,
    addCashBookEntry,
  } = useFinanceStore();
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  // ── Multi-Dimensional Filter Bar State ──
  const [selectedProperty, setSelectedProperty] = useState("all");
  const [selectedUnit, setSelectedUnit] = useState("all");
  const [selectedCustomer, setSelectedCustomer] = useState("all");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortAsc, setSortAsc] = useState(false);

  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<TenantReceiptDetails | null>(null);

  const [settleTarget, setSettleTarget] = useState<DepositRecord | null>(null);
  const [settleDeductions, setSettleDeductions] = useState("0");
  const [settlePaymentMethod, setSettlePaymentMethod] = useState<"BANK" | "CASH">("BANK");
  const [settleBankGlCode, setSettleBankGlCode] = useState("12000001");
  const [settleLoading, setSettleLoading] = useState(false);
  const settleInFlightRef = useRef(false);

  // ── Collect Security Deposit modal state ─────────────────────────────────
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectLoading, setCollectLoading] = useState(false);
  const [collectLeaseId, setCollectLeaseId] = useState("");
  const [collectDepositType, setCollectDepositType] = useState<
    "SECURITY" | "GUARANTEE" | "QATAR_COOL" | "KAHRAMAA" | "SERVICE_FEE" | "RESERVATION"
  >("SECURITY");
  const [collectAmount, setCollectAmount] = useState("");
  const [collectMode, setCollectMode] = useState<"Cash" | "Bank Transfer" | "Cheque">("Bank Transfer");
  const [collectRef, setCollectRef] = useState("");
  const [collectDate, setCollectDate] = useState(new Date().toISOString().split("T")[0]);

  // ── Collect Reservation Hold / Token Amount modal state ───────────────────
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdLoading, setHoldLoading] = useState(false);
  const [holdUnitSelection, setHoldUnitSelection] = useState(""); // "unitId" or "res:reservationId"
  const [holdTenantName, setHoldTenantName] = useState("");
  const [holdPropertyName, setHoldPropertyName] = useState("");
  const [holdUnitRef, setHoldUnitRef] = useState("");
  const [holdAmount, setHoldAmount] = useState("2000");
  const [holdPaymentMode, setHoldPaymentMode] = useState<"Cash" | "Bank Transfer" | "Cheque">("Cash");
  const [holdDate, setHoldDate] = useState(new Date().toISOString().split("T")[0]);
  const [holdCashierStaff, setHoldCashierStaff] = useState("");
  const [holdBankName, setHoldBankName] = useState("Qatar National Bank (QNB)");
  const [holdTransferRef, setHoldTransferRef] = useState("");
  const [holdChequeNo, setHoldChequeNo] = useState("");
  const [holdChequeBank, setHoldChequeBank] = useState("Commercial Bank of Qatar (CBQ)");
  const [holdChequeDate, setHoldChequeDate] = useState(new Date().toISOString().split("T")[0]);
  const [holdNotes, setHoldNotes] = useState("");

  const [financeStaffList, setFinanceStaffList] = useState<string[]>([]);

  useEffect(() => {
    async function fetchHrmsStaff() {
      try {
        const emps = await HrmsApi.getEmployees();
        const list = (emps || []).map((emp: any) => {
          const fullName = [emp.first_name, emp.last_name].filter(Boolean).join(" ").trim() || emp.name || "Employee";
          const desig = emp.designations?.title || emp.designation_title || emp.designation || emp.job_title || "";
          return desig ? `${fullName} - ${desig}` : fullName;
        });
        setFinanceStaffList(list);
        if (list.length > 0) {
          setHoldCashierStaff(list[0]);
        }
      } catch {
        setFinanceStaffList([]);
      }
    }
    fetchHrmsStaff();
  }, []);

  useEffect(() => {
    load();
    const channel = db
      .channel("deposits-guarantees:live")
      .on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table: "fin_deposits" },
        () => { load(false); }
      )
      .subscribe();

    return () => { db.removeChannel(channel); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function load(showLoading = true) {
    if (showLoading) setLoading(true);
    try {
      let dbData: any[] = [];
      try {
        const [depRes, vchRes] = await Promise.all([
          db.from("fin_deposits").select("*").order("created_at", { ascending: false }),
          db.from("fin_vouchers").select("reference_no, description, voucher_date").like("voucher_number", "VCH-SD-%")
        ]);
        if (!depRes.error && depRes.data) {
          const vchByRef = new Map<string, any>();
          (vchRes.data || []).forEach((v: any) => {
            if (v.reference_no) vchByRef.set(v.reference_no, v);
          });
          dbData = depRes.data.map((d: any) => {
            const vch = vchByRef.get(d.receipt_ref);
            // fin_deposits stores only the lease id; the tenant, unit and property come from that lease.
            const ownLease = d.lease_id ? (leases || []).find((l: any) => String(l.reservationId || "") === String(d.lease_id) || String(l.id) === String(d.lease_id)) : undefined;
            let tenant = d.tenant_name || ownLease?.tenantName || "";
            let unit = d.unit_ref || ownLease?.unit || "";
            let prop = d.property_name || ownLease?.property || "";
            if (vch?.description) {
              const m = vch.description.match(/Security Deposit Receipt\s*[-–]\s*(.*?)\s*\((.*?)\)/i);
              if (m) {
                tenant = tenant || m[1].trim();
                unit = unit || m[2].trim();
                if (unit.includes("-")) prop = prop || unit.split("-")[0].trim();
              }
            }
            return {
              ...d,
              tenant_name: tenant || d.tenant_name || "—",
              unit_ref: unit || d.unit_ref || "—",
              property_name: prop || d.property_name || "—",
              created_at: d.created_at || vch?.voucher_date || d.deposit_date,
            };
          });
        }
      } catch (e) { /* fallback */ }

      const contextDeposits: DepositRecord[] = (sharedVouchers || [])
        .filter(v => {
          const name = v.name.toLowerCase();
          const credit = v.credit.toLowerCase();
          return (
            credit.includes("21100") ||
            credit.includes("21500") ||
            credit.includes("refundable") ||
            credit.includes("security deposit") ||
            name.includes("security deposit") ||
            name.includes("kahramaa") ||
            name.includes("qatar cool") ||
            name.includes("reservation") ||
            name.includes("service fee") ||
            name.includes("guarantee cheque") ||
            name.includes("utility deposit")
          );
        })
        .map((v, idx) => {
          const lease = leases?.find((l) => l.id === v.leaseId);
          const isSettled = (v.status as any) === "settled" || (lease && lease.status === "closed");
          return {
            id: v.id || `ctx-dep-${idx}`,
            leaseId: v.leaseId,
            deposit_type: v.name.replace("Receipts Voucher - ", "").replace("Receipt Voucher - ", ""),
            coa_account_code: v.credit || "21100 - Refundable Deposit Liability",
            amount: Number(v.amount) || 0,
            status: isSettled ? "Settled" : "Refundable",
            deduction_amount: v.settlement_deductions != null ? Number(v.settlement_deductions) : undefined,
            refund_amount: v.settlement_refund != null ? Number(v.settlement_refund) : undefined,
            settled_at: v.settlement_date || (lease && (lease as any).actualVacateDate),
            property_name: lease?.property || "—",
            unit_ref: lease?.unit || "—",
            tenant_name: lease?.tenantName || "—",
            lease_start_date: lease?.startDate || "2025-10-01",
            lease_end_date: lease?.endDate || "2026-09-30",
            monthly_rent: lease?.monthlyRent || 5600,
            total_contract_rent: (lease?.monthlyRent ? lease.monthlyRent * 12 : 67200),
            created_at: lease?.startDate || "2026-08-01",
          };
        });

      const allMap = new Map<string, DepositRecord>();

      if (dbData.length > 0) {
        dbData.forEach(d => {
          const isSettledDb = d.status === "Settled" || d.status === "Refunded";
          const rec: DepositRecord = {
            id: d.id,
            leaseId: d.lease_id,
            deposit_type: d.deposit_type || "Security Deposit (21500)",
            coa_account_code: d.coa_account_code || "21500 - Deposits - Leasing Customers",
            amount: Number(d.amount) || 0,
            status: isSettledDb ? "Settled" : "Refundable",
            deduction_amount: d.deduction_amount != null ? Number(d.deduction_amount) : undefined,
            refund_amount: d.refund_amount != null ? Number(d.refund_amount) : undefined,
            settled_at: d.settled_at,
            property_name: d.property_name || "—",
            unit_ref: d.unit_ref || "—",
            tenant_name: d.tenant_name || "—",
            lease_start_date: d.lease_start_date,
            lease_end_date: d.lease_end_date,
            created_at: d.created_at,
          };
          allMap.set(String(d.id), rec);
        });
      } else {
        contextDeposits.forEach(cd => {
          allMap.set(String(cd.id), cd);
        });
      }

      // Also propagate settlement status from any closed leases
      for (const d of allMap.values()) {
        const lease = leaseOfDeposit({ leaseId: d.leaseId, tenant: d.tenant_name, unit: d.unit_ref, property: d.property_name }, leases || []);
        if (lease && lease.status === "closed") {
          d.status = "Settled";
          if (!d.settled_at) {
            d.settled_at = (lease as any).actualVacateDate || (lease as any).moveOutDate || new Date().toISOString().split("T")[0];
          }
        }
      }

      const merged = Array.from(allMap.values());
      merged.sort((a, b) => new Date(b.lease_start_date || b.created_at || "").getTime() - new Date(a.lease_start_date || a.created_at || "").getTime());
      setDeposits(merged);
      setPage(1);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      if (showLoading) setLoading(false);
    }
  }

  async function confirmSettle() {
    if (!settleTarget || settleInFlightRef.current) return;
    const { id } = settleTarget;
    const amount = Number(settleTarget.amount);
    const deductions = parseFloat(settleDeductions) || 0;
    const refund = Math.max(0, amount - deductions);

    settleInFlightRef.current = true;
    setSettleLoading(true);
    try {
      const targetDep = settleTarget;
      const todayStr = new Date().toISOString().split("T")[0];
      const targetProp = targetDep.property_name && targetDep.property_name !== "—" ? targetDep.property_name : "—";
      const targetUnit = targetDep.unit_ref && targetDep.unit_ref !== "—" ? targetDep.unit_ref : "—";
      const targetTenant = targetDep.tenant_name && targetDep.tenant_name !== "—" ? targetDep.tenant_name : "—";

      const isStringId = typeof id === "string" && (id.startsWith("v") || id.startsWith("ctx-") || id.startsWith("dep-") || isNaN(Number(id)));
      if (isStringId) {
        const depositCode = String(targetDep.coa_account_code || "21500001").trim().split(/\s+/)[0];
        const lines: Array<{ account_code: string; debit: number; credit: number; description: string }> = [
          {
            account_code: depositCode,
            debit: amount,
            credit: 0,
            description: `Security Deposit Release – ${targetTenant} (${targetUnit})`,
          },
        ];
        if (deductions > 0) {
          lines.push({
            account_code: "41201003",
            debit: 0,
            credit: deductions,
            description: `Damage / Deduction Recovery – ${targetTenant} (${targetUnit})`,
          });
        }
        if (refund > 0) {
          lines.push({
            account_code: settleBankGlCode || (settlePaymentMethod === "CASH" ? "12100001" : "12000001"),
            debit: 0,
            credit: refund,
            description: `Deposit Refund via ${settlePaymentMethod === "CASH" ? "Cash" : "Bank"} – ${targetTenant}`,
          });
        }
        await postVoucher({
          voucher_date: todayStr,
          voucher_type: "Payment",
          description: `Deposit Settlement & Refund – ${targetTenant} (${targetUnit})`,
          reference_no: `DEP-REF-${String(id).slice(-8)}`,
          idempotency_key: `DEP_SETTLE|${id}`,
          source_type: "FIN_DEPOSIT_SETTLEMENT",
          source_id: String(id),
          property_id: targetProp !== "—" ? targetProp : undefined,
          lines,
        });
        setSharedVouchers(prev => prev.map(v => v.id === id ? {
          ...v,
          status: "settled" as any,
          settlement_deductions: deductions,
          settlement_refund: refund,
          settlement_date: todayStr,
        } : v));
        setDeposits(prev => prev.map(d => d.id === id ? {
          ...d,
          status: "Settled",
          deduction_amount: deductions,
          refund_amount: refund,
          settled_at: todayStr,
        } : d));
      } else {
        await settleDeposit(Number(id), deductions, refund, undefined, undefined, targetUnit !== "—" ? targetUnit : undefined, {
          bankGlCode: settleBankGlCode,
          paymentMethod: settlePaymentMethod,
        });
      }

      window.dispatchEvent(new Event("finance_vouchers_updated"));

      const refReceipt: TenantReceiptDetails = {
        receiptNo: `REC-REF-${String(id).slice(-4)}`,
        acknowledgementNo: `ACK-REF-${id}`,
        date: todayStr,
        tenantName: targetTenant,
        propertyName: targetProp,
        unitRef: targetUnit,
        leaseStartDate: targetDep.lease_start_date || todayStr,
        leaseEndDate: targetDep.lease_end_date || todayStr,
        monthlyRent: targetDep.monthly_rent || 0,
        totalContractRent: targetDep.total_contract_rent || 0,
        depositAmount: targetDep.amount || 0,
        depositMode: "Bank Transfer",
        pdcCount: 0,
        pdcs: [],
        vouchers: [
          {
            receiptNo: `DEP-GROSS-${Date.now().toString().slice(-4)}`,
            name: `${targetDep.deposit_type} (Gross Deposit Released)`,
            amount: amount,
            method: "Deposit Release",
            debit: "21100 - Refundable Deposit Liability",
            credit: "21100 - Refundable Deposit Liability",
          },
          ...(deductions > 0 ? [{
            receiptNo: `DED-OFFSET-${Date.now().toString().slice(-4)}`,
            name: `Approved Deductions (Damage & Utility Offset) [− QR ${deductions.toLocaleString()}]`,
            amount: deductions,
            method: "Deposit Offset",
            debit: "21100 - Refundable Deposit Liability",
            credit: "41201 - Damage & Utility Recovery",
          }] : []),
          {
            receiptNo: `PV-REF-${Date.now().toString().slice(-4)}`,
            name: `Net Settlement Refund Disbursed to Tenant [QR ${refund.toLocaleString()}]`,
            amount: refund,
            method: "Bank Transfer",
            debit: "21100 - Refundable Deposit Liability",
            credit: "12000 - Bank Operating Account",
          },
        ],
        totalCollected: refund,
        cashierName: "Finance Department",
        notes: `OFFICIAL SETTLEMENT REFUND RECEIPT (${targetDep.deposit_type}): Gross: QR ${amount.toLocaleString()} | Approved Deductions: QR ${deductions.toLocaleString()} | Net Refund Paid: QR ${refund.toLocaleString()}. Auto-posted to GL 21100, 12000 & 41201.`,
      };
      setReceiptData(refReceipt);
      setReceiptOpen(true);

      toast.success(`${targetDep.deposit_type} Settled & Refunded for ${targetTenant}. Official Refund Receipt generated.`);
      setSettleTarget(null);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      settleInFlightRef.current = false;
      setSettleLoading(false);
    }
  }

  // ── Collect a new security deposit ───────────────────────────────────────
  async function handleCollectDeposit() {
    const lease = leases?.find((l) => l.id === collectLeaseId);
    const amount = parseFloat(collectAmount);
    if (!lease) { toast.error("Please select a lease / tenant."); return; }
    if (!amount || amount <= 0) { toast.error("Enter a valid amount."); return; }

    setCollectLoading(true);
    try {
      const customerId = (lease as any).customerId || "";
      const propertyId = (lease as any).propertyId || lease.property;
      const unitId     = (lease as any).unitId || lease.unit;

      await collectSecurityDeposit({
        amount,
        tenant_id:   customerId,
        property_id: propertyId,
        unit_id:     unitId,
        lease_id:    lease.id,
        mode:        collectMode === "Cash" ? "Cash" : "Bank",
        depositType: collectDepositType,
        ref:         collectRef.trim() || `${collectDepositType} deposit collected`,
        unit_name:   lease.unit,
      });

      addFinanceStoreVoucher({
        voucher_no:   `VCH-DEP-${Date.now()}`,
        voucher_type: "Receipt Voucher",
        date:         collectDate,
        name:         `Security Deposit (${collectDepositType}) - ${lease.tenantName}`,
        debit:        collectMode === "Cash" ? "Cash In Hand" : "Bank Operating Account",
        debit_code:   collectMode === "Cash" ? "12100" : "12000",
        credit:       "Security Deposit Liability",
        credit_code:  collectDepositType === "SECURITY" ? "21500" : "21100",
        amount,
        method:       collectMode,
        property_name: lease.property,
        unit_ref:      lease.unit,
        tenant_name:   lease.tenantName,
      }, { skipDbPersist: true });

      const receipt: TenantReceiptDetails = {
        receiptNo:        `REC-DEP-${Date.now().toString().slice(-6)}`,
        acknowledgementNo:`ACK-DEP-${lease.unit}-${Date.now().toString().slice(-4)}`,
        date:             collectDate,
        tenantName:       lease.tenantName || "—",
        propertyName:     lease.property  || "Property",
        unitRef:          lease.unit       || "Unit",
        leaseStartDate:   lease.startDate  || collectDate,
        leaseEndDate:     lease.endDate    || collectDate,
        monthlyRent:      lease.monthlyRent || 0,
        totalContractRent: lease.monthlyRent ? lease.monthlyRent * 12 : 0,
        depositAmount:    amount,
        depositMode:      collectMode,
        pdcCount:         0,
        pdcs:             [],
        vouchers: [{
          receiptNo: `DEP-RV-${Date.now().toString().slice(-4)}`,
          name:      `${collectDepositType} Security Deposit Receipt`,
          amount,
          method:    collectMode,
          debit:     collectMode === "Cash" ? "Cash In Hand (12100)" : "Bank Operating Account (12000)",
          credit:    collectDepositType === "SECURITY" ? "Security Deposit Liability (21500)" : "Refundable Deposit Liability (21100)",
        }],
        totalCollected: amount,
        cashierName:    "Finance Department",
        notes: `Security Deposit collected: ${collectDepositType} — QAR ${amount.toLocaleString()} via ${collectMode}. Lease: ${lease.tenantName} | ${lease.property} | ${lease.unit}. ${collectRef ? `Ref: ${collectRef}` : ""}`,
      };
      setReceiptData(receipt);
      setReceiptOpen(true);

      // Reset form
      setCollectOpen(false);
      setCollectLeaseId("");
      setCollectAmount("");
      setCollectRef("");
      setCollectDepositType("SECURITY");
      setCollectMode("Bank Transfer");

      toast.success(`Security Deposit of QAR ${amount.toLocaleString()} collected for ${lease.tenantName} · ${lease.unit}.`);
      await load(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to collect deposit.");
    } finally {
      setCollectLoading(false);
    }
  }

  // ── Helper to open and prepopulate Hold Token Modal ─────────────────────────
  function openHoldModal() {
    // If there are existing reservations or available units, pre-select the first one
    const availableUnit = (units || []).find((u) => u.status === "Available") || (units || [])[0];
    const pendingRes = (reservations || []).find((r) => r.status === "reserved");

    if (pendingRes) {
      setHoldUnitSelection(`res:${pendingRes.id}`);
      setHoldTenantName(pendingRes.tenantName || "Prospective Tenant");
      setHoldPropertyName(pendingRes.property || "Property");
      setHoldUnitRef(pendingRes.unit || "Unit");
      setHoldAmount(String(pendingRes.tokenAmount || 2000));
    } else if (availableUnit) {
      setHoldUnitSelection(`unit:${availableUnit.id}`);
      setHoldTenantName("");
      setHoldPropertyName(availableUnit.property);
      setHoldUnitRef(availableUnit.unit);
      setHoldAmount("2000");
    }

    setHoldPaymentMode("Cash");
    setHoldDate(new Date().toISOString().split("T")[0]);
    setHoldNotes("");
    setHoldOpen(true);
  }

  // ── Handle Collect Hold/Token Amount for Reservation ───────────────────────
  async function handleCollectHold() {
    const amount = parseFloat(holdAmount);
    if (!holdTenantName.trim()) {
      toast.error("Please enter the prospective tenant's name.");
      return;
    }
    if (!holdUnitRef.trim()) {
      toast.error("Please select a property and unit.");
      return;
    }
    if (!amount || amount <= 0) {
      toast.error("Enter a valid hold/token amount.");
      return;
    }

    setHoldLoading(true);
    try {
      const receiptNo = `RV-HOLD-${holdUnitRef.replace(/\W/g, "")}-${Date.now().toString().slice(-4)}`;
      const cashierText = holdCashierStaff ? `Cashier: ${holdCashierStaff}` : "Finance Desk";

      let paymentDetailText = "";
      if (holdPaymentMode === "Cash") {
        paymentDetailText = `${cashierText} · Cash`;
      } else if (holdPaymentMode === "Bank Transfer") {
        paymentDetailText = `${cashierText} · Bank: ${holdBankName} · Ref: ${holdTransferRef || receiptNo}`;
      } else {
        paymentDetailText = `${cashierText} · Cheque #${holdChequeNo || "PDC"} · Bank: ${holdChequeBank} · Due: ${holdChequeDate}`;
      }

      // 1. Update or create Reservation in AppData
      const isResSelection = holdUnitSelection.startsWith("res:");
      const existingResId = isResSelection ? holdUnitSelection.replace("res:", "") : null;

      if (existingResId) {
        setReservations((prev) =>
          prev.map((r) =>
            r.id === existingResId
              ? {
                  ...r,
                  tokenAmount: amount,
                  tokenPaymentMode: holdPaymentMode,
                  tokenReceiptNo: receiptNo,
                  tenantName: holdTenantName,
                  isHold: true,
                }
              : r
          )
        );
      } else {
        const newRes: any = {
          id: `r${Date.now()}`,
          property: holdPropertyName,
          unit: holdUnitRef,
          tenantName: holdTenantName,
          startDate: holdDate,
          validUntil: new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0],
          rent: 0,
          status: "reserved",
          isHold: true,
          tokenAmount: amount,
          tokenPaymentMode: holdPaymentMode,
          tokenReceiptNo: receiptNo,
          remarks: holdNotes || `Token Hold of QAR ${amount} collected by ${holdCashierStaff}`,
        };
        setReservations((prev) => [newRes, ...prev]);
      }

      // Mark unit as Reserved if available
      setUnits((prev) =>
        prev.map((u) => (u.unit === holdUnitRef ? { ...u, status: "Reserved" } : u))
      );

      // 2. Post Shared AppData Voucher
      const holdVoucher: any = {
        id: `v-hold-${Date.now()}`,
        leaseId: "",
        name: `Receipt Voucher - Reservation Token Advance (${holdTenantName}) [${paymentDetailText}]`,
        receiptNo: receiptNo,
        method: holdPaymentMode,
        period: "Unit Hold Token Advance",
        debit:
          holdPaymentMode === "Bank Transfer"
            ? "Bank Operating Account (12000)"
            : holdPaymentMode === "Cheque"
            ? "PDC In Hand Account (12900)"
            : "Cash In Hand (12100)",
        credit: `Reservation Advance Liability - ${holdUnitRef} (21100001)`,
        amount: amount,
        status: "posted",
      };
      setSharedVouchers((prev) => [holdVoucher, ...prev]);

      // 3. Post Finance Store General Ledger Voucher
      addFinanceStoreVoucher({
        voucher_no: receiptNo,
        voucher_type: "Receipt Voucher",
        date: holdDate,
        name: `Reservation Token Advance — ${holdTenantName} (${holdUnitRef}) [${paymentDetailText}]`,
        debit:
          holdPaymentMode === "Bank Transfer"
            ? "Bank Operating Account"
            : holdPaymentMode === "Cheque"
            ? "PDC In Hand Account"
            : "Cash In Hand",
        debit_code:
          holdPaymentMode === "Bank Transfer"
            ? "12000"
            : holdPaymentMode === "Cheque"
            ? "12900"
            : "12100",
        credit: "Reservation Advance Liability (21100001)",
        credit_code: "21100001",
        amount: amount,
        method: holdPaymentMode,
        property_name: holdPropertyName,
        unit_ref: holdUnitRef,
        tenant_name: holdTenantName,
      });

      // 4. Cash book entry if Cash
      if (holdPaymentMode === "Cash") {
        addCashBookEntry({
          date: holdDate,
          voucher: receiptNo,
          description: `Reservation Token Advance — ${holdTenantName} / ${holdUnitRef} (${cashierText})`,
          type: "in",
          amount: amount,
        });
      }

      // 5. Create official Tenant Receipt Modal
      const receipt: TenantReceiptDetails = {
        receiptNo: receiptNo,
        acknowledgementNo: `ACK-HOLD-${holdUnitRef}-${Date.now().toString().slice(-4)}`,
        date: holdDate,
        tenantName: holdTenantName,
        propertyName: holdPropertyName,
        unitRef: holdUnitRef,
        leaseStartDate: holdDate,
        leaseEndDate: new Date(Date.now() + 365 * 86400000).toISOString().split("T")[0],
        monthlyRent: 0,
        totalContractRent: 0,
        depositAmount: amount,
        depositMode: `${holdPaymentMode} (Hold / Token Amount)`,
        pdcCount: 0,
        pdcs: [],
        vouchers: [
          {
            receiptNo: receiptNo,
            name: `Reservation Hold / Token Advance (GL 21100001)`,
            amount: amount,
            method: holdPaymentMode,
            debit:
              holdPaymentMode === "Bank Transfer"
                ? "Bank Operating Account (12000)"
                : holdPaymentMode === "Cheque"
                ? "PDC In Hand (12900)"
                : "Cash In Hand (12100)",
            credit: "Reservation Advance Liability (21100001)",
          },
        ],
        totalCollected: amount,
        cashierName: holdCashierStaff || "Finance Department",
        notes: `OFFICIAL TOKEN HOLD RECEIPT: Refundable hold deposit of QAR ${amount.toLocaleString()} received via ${holdPaymentMode} for ${holdUnitRef} (${holdPropertyName}) from ${holdTenantName}. ${holdNotes ? `Notes: ${holdNotes}. ` : ""}Auto-posted to GL 21100001 (Reservation Advance Liability).`,
      };

      setReceiptData(receipt);
      setReceiptOpen(true);

      // Close modal
      setHoldOpen(false);
      toast.success(
        `Reservation Token of QAR ${amount.toLocaleString()} collected for ${holdTenantName} · ${holdUnitRef}. Unit is held!`
      );
      await load(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to collect hold token amount.");
    } finally {
      setHoldLoading(false);
    }
  }

  function handleViewReceipt(dep: DepositRecord) {
    const isSettled = dep.status === "Settled";
    const grossAmt = Number(dep.amount) || 0;
    const deductionAmt = Number(dep.deduction_amount) || 0;
    const refundAmt = dep.refund_amount != null ? Number(dep.refund_amount) : Math.max(0, grossAmt - deductionAmt);

    const details: TenantReceiptDetails = {
      receiptNo: dep.receipt_no || (isSettled ? `REC-REF-${String(dep.id).slice(-4)}` : `REC-DEP-${String(dep.id).slice(-4)}`),
      acknowledgementNo: `DEP-ACK-${dep.id}`,
      date: isSettled && dep.settled_at ? dep.settled_at.split("T")[0] : new Date().toISOString().split("T")[0],
      tenantName: dep.tenant_name && dep.tenant_name !== "—" ? dep.tenant_name : "—",
      propertyName: dep.property_name && dep.property_name !== "—" ? dep.property_name : "—",
      unitRef: dep.unit_ref && dep.unit_ref !== "—" ? dep.unit_ref : "—",
      leaseStartDate: dep.lease_start_date || "2025-10-01",
      leaseEndDate: dep.lease_end_date || "2026-09-30",
      monthlyRent: dep.monthly_rent || 5600,
      totalContractRent: dep.total_contract_rent || (dep.monthly_rent ? dep.monthly_rent * 12 : 67200),
      depositAmount: grossAmt,
      depositMode: isSettled ? "Bank Transfer (Settlement Refund)" : (dep.deposit_type || "Refundable Security Deposit"),
      pdcCount: 0,
      pdcs: [],
      vouchers: isSettled
        ? [
            {
              receiptNo: `DEP-GROSS-${String(dep.id).slice(-4)}`,
              name: `${dep.deposit_type} (Gross Deposit Released)`,
              amount: grossAmt,
              method: "Deposit Release",
              debit: "21100 - Refundable Deposit Liability",
              credit: "21100 - Refundable Deposit Liability",
            },
            ...(deductionAmt > 0
              ? [{
                  receiptNo: `DED-OFFSET-${String(dep.id).slice(-4)}`,
                  name: `Approved Deductions (Damage & Utility Offset) [− QR ${deductionAmt.toLocaleString()}]`,
                  amount: deductionAmt,
                  method: "Deposit Offset",
                  debit: "21100 - Refundable Deposit Liability",
                  credit: "41201 - Damage & Utility Recovery",
                }]
              : []),
            {
              receiptNo: `PV-REF-${String(dep.id).slice(-4)}`,
              name: `Net Settlement Refund Disbursed to Tenant [QR ${refundAmt.toLocaleString()}]`,
              amount: refundAmt,
              method: "Bank Transfer",
              debit: "21100 - Refundable Deposit Liability",
              credit: "12000 - Bank Operating Account",
            },
          ]
        : [{
            receiptNo: dep.receipt_no || `RV-DEP-${dep.id}`,
            name: `${dep.deposit_type} Voucher`,
            amount: grossAmt,
            debit: "Cash In Hand / Bank",
            credit: dep.coa_account_code || "21100 - Refundable Deposit Liability",
          }],
      totalCollected: isSettled ? refundAmt : grossAmt,
      cashierName: "Finance Department",
      notes: isSettled
        ? `OFFICIAL SETTLEMENT REFUND RECEIPT (${dep.deposit_type}): Gross: QR ${grossAmt.toLocaleString()} | Approved Deductions: QR ${deductionAmt.toLocaleString()} | Net Refund Paid: QR ${refundAmt.toLocaleString()}. Auto-posted to GL 21100, 12000 & 41201.`
        : `Official acknowledgment for ${dep.deposit_type} held under GL ${dep.coa_account_code}. Status: ${dep.status} (By Default Refundable).`,
    };
    setReceiptData(details);
    setReceiptOpen(true);
  }

  const propertyOptions = useMemo(() => {
    const set = new Set<string>();
    deposits.forEach(d => { if (d.property_name && d.property_name !== "—") set.add(d.property_name); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [deposits]);

  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    deposits.forEach(d => {
      if (selectedProperty !== "all" && d.property_name !== selectedProperty) return;
      if (d.unit_ref && d.unit_ref !== "—") set.add(d.unit_ref);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  }, [deposits, selectedProperty]);

  const customerOptions = useMemo(() => {
    const set = new Set<string>();
    deposits.forEach(d => { if (d.tenant_name && d.tenant_name !== "—") set.add(d.tenant_name); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [deposits]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    deposits.forEach(d => {
      const dt = d.settled_at || d.created_at || d.lease_start_date || "";
      if (dt.length >= 7) set.add(dt.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [deposits]);

  const resetFilters = () => {
    setSelectedProperty("all");
    setSelectedUnit("all");
    setSelectedCustomer("all");
    setSelectedMonth("all");
    setStatusFilter("all");
    setSearchQuery("");
    setFromDate("");
    setToDate("");
    setSortAsc(false);
    setPage(1);
  };

  const filteredDeposits = useMemo(() => {
    let list = deposits.filter(d => {
      if (selectedProperty !== "all" && d.property_name !== selectedProperty) return false;
      if (selectedUnit !== "all" && d.unit_ref !== selectedUnit) return false;
      if (selectedCustomer !== "all" && d.tenant_name !== selectedCustomer) return false;
      if (statusFilter !== "all" && d.status.toLowerCase() !== statusFilter.toLowerCase()) return false;
      
      const entryDate = (d.settled_at ? d.settled_at.split("T")[0] : (d.created_at ? d.created_at.split("T")[0] : (d.lease_start_date || "2026-08-01")));
      if (selectedMonth !== "all" && !entryDate.startsWith(selectedMonth)) return false;
      if (fromDate && entryDate < fromDate) return false;
      if (toDate && entryDate > toDate) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          (d.tenant_name || "").toLowerCase().includes(q) ||
          (d.property_name || "").toLowerCase().includes(q) ||
          (d.unit_ref || "").toLowerCase().includes(q) ||
          (d.deposit_type || "").toLowerCase().includes(q) ||
          (d.coa_account_code || "").toLowerCase().includes(q) ||
          String(d.id).toLowerCase().includes(q) ||
          String(d.amount).includes(q);
        if (!match) return false;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      const dateA = a.settled_at || a.created_at || a.lease_start_date || "";
      const dateB = b.settled_at || b.created_at || b.lease_start_date || "";
      const comp = dateA.localeCompare(dateB);
      return sortAsc ? comp : -comp;
    });

    return list;
  }, [deposits, selectedProperty, selectedUnit, selectedCustomer, selectedMonth, statusFilter, searchQuery, fromDate, toDate, sortAsc]);

  const totalFilteredAmount = useMemo(() => {
    return filteredDeposits.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
  }, [filteredDeposits]);

  const totalPages = Math.max(1, Math.ceil(filteredDeposits.length / PAGE_SIZE));
  const paginated = filteredDeposits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>Deposits &amp; Guarantees (GL 21100)</CardTitle>
              <Badge variant="secondary" className="text-[11px] bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 font-normal">
                By-Default Refundable Liabilities
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Reservation Advances, Kahramaa, Qatar Cool, Service Fee Deposits, Unclaimed Deposits &amp; Guarantee Cheques Received ({deposits.length} records)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">{deposits.length} Total</Badge>
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 border-emerald-600/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-xs font-semibold"
              onClick={openHoldModal}
            >
              <BookmarkCheck className="h-3.5 w-3.5 text-emerald-600" /> Collect Hold / Token Amount
            </Button>
            <Button
              size="sm"
              className="h-8 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
              onClick={() => setCollectOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" /> Collect Security Deposit
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex items-start gap-2.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/50 p-3 text-xs">
            <Info className="h-4 w-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
            <div className="space-y-0.5">
              <span className="font-semibold text-emerald-900 dark:text-emerald-200">GL 21100 Refundable Policy:</span>
              <p className="text-emerald-800/90 dark:text-emerald-300/90 leading-relaxed">
                All deposits in this registry (Reservation Advance, Kahramaa, Qatar Cool, Service Fees, and Guarantee Cheques) are <strong>by default refundable</strong> and ready for immediate settlement without manual reclassification.
              </p>
            </div>
          </div>

          {/* ── MULTI-DIMENSIONAL FILTER BAR (Property, Unit, Customer, Month, Date) ── */}
          <div className="rounded-xl border bg-muted/25 p-3.5 space-y-3 mb-4">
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
                  <Calendar className="h-3 w-3" /> Entry Month
                </Label>
                <Select value={selectedMonth} onValueChange={(v) => { setSelectedMonth(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs bg-background font-mono">
                    <SelectValue placeholder="All Months" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Entry Months</SelectItem>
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
                  <CheckCircle2 className="h-3 w-3" /> Refund Status
                </Label>
                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses ({deposits.length})</SelectItem>
                    <SelectItem value="refundable">Refundable (Held)</SelectItem>
                    <SelectItem value="settled">Settled / Refunded</SelectItem>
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
                  placeholder="Search receipt #, tenant, property, unit, GL..."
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
          <div className="flex items-center justify-between text-xs px-1 mb-3">
            <span className="text-muted-foreground">
              Showing <strong className="text-foreground">{filteredDeposits.length}</strong> of {deposits.length} deposits
              {selectedProperty !== "all" ? ` • Property: ${selectedProperty}` : ""}
              {selectedUnit !== "all" ? ` • Unit: ${selectedUnit}` : ""}
              {selectedCustomer !== "all" ? ` • Customer: ${selectedCustomer}` : ""}
              {selectedMonth !== "all" ? ` • Month: ${selectedMonth}` : ""}
              {statusFilter !== "all" ? ` • Status: ${statusFilter}` : ""}
            </span>
            <span className="font-mono">
              Filtered Total: <strong className="text-emerald-600 font-bold">QR {totalFilteredAmount.toLocaleString()}</strong>
            </span>
          </div>

          {loading ? <p className="text-sm text-muted-foreground py-4">Loading...</p> : (
            <>
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="font-bold text-xs">Entry Date</TableHead>
                      <TableHead className="font-bold text-xs">Deposit Type</TableHead>
                      <TableHead className="font-bold text-xs">GL Account</TableHead>
                      <TableHead className="font-bold text-xs">Property</TableHead>
                      <TableHead className="font-bold text-xs">Unit</TableHead>
                      <TableHead className="font-bold text-xs">Tenant</TableHead>
                      <TableHead className="text-right font-bold text-xs">Amount (QAR)</TableHead>
                      <TableHead className="font-bold text-xs">Refund Status</TableHead>
                      <TableHead className="font-bold text-xs text-right pr-4">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginated.length === 0 && (
                      <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">No deposits found matching your filter criteria.</TableCell></TableRow>
                    )}
                    {paginated.map(d => (
                      <TableRow key={String(d.id)} className="hover:bg-muted/30">
                        <TableCell className="font-mono text-xs text-muted-foreground">{showDate(d.settled_at || d.lease_start_date || d.created_at) || "—"}</TableCell>
                        <TableCell className="text-xs font-medium">
                          <div className="flex items-center gap-1.5">
                            <span>{d.deposit_type}</span>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground max-w-[200px] truncate" title={d.coa_account_code}>
                          {d.coa_account_code}
                        </TableCell>
                        <TableCell className="text-xs">{d.property_name || "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{d.unit_ref || "—"}</TableCell>
                        <TableCell className="text-xs">{d.tenant_name || "—"}</TableCell>
                        <TableCell className="text-right font-bold font-mono text-xs">
                          <div>{Number(d.amount).toLocaleString()}</div>
                          {d.status === "Settled" && d.deduction_amount != null && d.deduction_amount > 0 && (
                            <div className="text-[10px] text-red-500 font-normal">−{Number(d.deduction_amount).toLocaleString()} ded.</div>
                          )}
                          {d.status === "Settled" && d.refund_amount != null && (
                            <div className="text-[10px] text-emerald-600 font-normal">↳ {Number(d.refund_amount).toLocaleString()} refunded</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={d.status === "Settled" ? "outline" : "secondary"}
                            className={`text-xs ${
                              d.status === "Settled"
                                ? "border-muted text-muted-foreground"
                                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300"
                            }`}
                          >
                            {d.status === "Settled" ? "Settled / Refunded" : "Refundable (Default)"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right pr-2 space-x-1">
                          <Button size="sm" variant="ghost" className="h-7 text-xs text-primary gap-1" onClick={() => handleViewReceipt(d)}>
                            <Receipt className="h-3 w-3" /> Receipt
                          </Button>
                          {d.status !== "Settled" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs border-emerald-500 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                              onClick={() => { setSettleTarget(d); setSettleDeductions("0"); }}
                            >
                              Settle &amp; Refund
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {filteredDeposits.length > PAGE_SIZE && (
                <div className="flex items-center justify-between mt-4 text-xs text-muted-foreground">
                  <span>Showing {((page - 1) * PAGE_SIZE) + 1}–{Math.min(page * PAGE_SIZE, filteredDeposits.length)} of {filteredDeposits.length}</span>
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

      <SettleRefundModal
        open={!!settleTarget}
        deposit={settleTarget}
        deductions={settleDeductions}
        onDeductionsChange={setSettleDeductions}
        paymentMethod={settlePaymentMethod}
        onPaymentMethodChange={setSettlePaymentMethod}
        bankGlCode={settleBankGlCode}
        onBankGlCodeChange={setSettleBankGlCode}
        onConfirm={() => void runSave(confirmSettle)}
        onCancel={() => setSettleTarget(null)}
        loading={settleLoading}
      />

      {/* ── COLLECT SECURITY DEPOSIT MODAL ─────────────────────────────── */}
      <Dialog open={collectOpen} onOpenChange={setCollectOpen}>
        <DialogContent className="sm:max-w-[680px] max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <ShieldCheck className="h-5 w-5 text-emerald-600" /> Collect Security Deposit
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Record a new security deposit payment. Posts double-entry GL and issues an official receipt.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 text-xs">
            {/* Lease / Tenant */}
            <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
              <Label className="text-[11px] font-semibold">Lease / Tenant Agreement <span className="text-destructive">*</span></Label>
              <Select value={collectLeaseId} onValueChange={setCollectLeaseId}>
                <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Select tenant lease" /></SelectTrigger>
                <SelectContent>
                  {(leases || []).map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.tenantName} — {l.unit} ({l.property}) • QR {l.monthlyRent?.toLocaleString()}/mo
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Deposit type + amount row */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Deposit Type <span className="text-destructive">*</span></Label>
                <Select value={collectDepositType} onValueChange={(v) => setCollectDepositType(v as typeof collectDepositType)}>
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SECURITY">Security Deposit (GL 21500)</SelectItem>
                    <SelectItem value="GUARANTEE">Guarantee Cheque (GL 21200)</SelectItem>
                    <SelectItem value="RESERVATION">Reservation Advance (GL 21100001)</SelectItem>
                    <SelectItem value="QATAR_COOL">Qatar Cool Deposit (GL 21100003)</SelectItem>
                    <SelectItem value="KAHRAMAA">Kahramaa Deposit (GL 21100004)</SelectItem>
                    <SelectItem value="SERVICE_FEE">Service Fee Deposit (GL 21100005)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Amount (QAR) <span className="text-destructive">*</span></Label>
                <Input type="number" min="0" step="0.01" className="h-8 text-xs font-mono" placeholder="e.g. 8500" value={collectAmount} onChange={(e) => setCollectAmount(e.target.value)} />
              </div>
            </div>

            {/* Mode + Date row */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Payment Mode</Label>
                <Select value={collectMode} onValueChange={(v) => setCollectMode(v as typeof collectMode)}>
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Cheque">Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Collection Date</Label>
                <Input type="date" className="h-8 text-xs" value={collectDate} onChange={(e) => setCollectDate(e.target.value)} />
              </div>
            </div>

            {/* Reference note */}
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Reference / Notes (Optional)</Label>
              <Textarea className="text-xs resize-none" rows={2} placeholder="e.g. Cheque No. QNB-00123, Bank transfer ref…" value={collectRef} onChange={(e) => setCollectRef(e.target.value)} />
            </div>

            {/* GL Preview */}
            <div className="rounded-lg border bg-blue-50/60 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800/40 p-3 space-y-2">
              <p className="text-[10px] font-bold text-blue-800 dark:text-blue-300 uppercase tracking-wider">Automatic Double-Entry GL Posting</p>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 bg-background/80 rounded px-2 py-1.5 border">
                  <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">Debit</span>
                  <span className="font-mono text-[10px] font-bold text-blue-700">{collectMode === "Cash" ? "GL 12100" : "GL 12000"}</span>
                  <span className="text-xs">{collectMode === "Cash" ? "Cash In Hand" : "Bank Operating Account"}</span>
                </div>
                <div className="flex items-center gap-2 bg-background/80 rounded px-2 py-1.5 border">
                  <ArrowDownLeft className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">Credit</span>
                  <span className="font-mono text-[10px] font-bold text-blue-700">{collectDepositType === "SECURITY" ? "GL 21500" : collectDepositType === "GUARANTEE" ? "GL 21200" : "GL 21100"}</span>
                  <span className="text-xs">{collectDepositType === "SECURITY" ? "Security Deposit Liability" : collectDepositType === "GUARANTEE" ? "Guarantee Cheque Liability" : "Refundable Deposit Liability"}</span>
                </div>
              </div>
              {collectAmount && parseFloat(collectAmount) > 0 && (
                <p className="text-[11px] text-blue-700 font-mono font-bold text-right">QAR {parseFloat(collectAmount).toLocaleString()}</p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => setCollectOpen(false)} disabled={collectLoading}>Cancel</Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              onClick={() => void runSave(handleCollectDeposit)}
              disabled={collectLoading || !collectLeaseId || !collectAmount}
            >
              {collectLoading ? <><Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />Posting…</> : <><ShieldCheck className="h-3.5 w-3.5" /> Collect &amp; Issue Receipt</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── COLLECT RESERVATION HOLD / TOKEN AMOUNT MODAL ───────────── */}
      <Dialog open={holdOpen} onOpenChange={setHoldOpen}>
        <DialogContent className="sm:max-w-[700px] max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-emerald-800 dark:text-emerald-300">
              <BookmarkCheck className="h-5 w-5 text-emerald-600" /> Collect Hold / Token Amount for Reservation
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Record a refundable reservation token advance to hold/lock a unit. Posts to GL 21100001 (Reservation Advance Liability) and issues an official receipt.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 text-xs">
            {/* Property Unit Selection */}
            <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-semibold">Select Property &amp; Unit / Reservation <span className="text-destructive">*</span></Label>
                <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300">
                  GL 21100001
                </Badge>
              </div>
              <Select
                value={holdUnitSelection}
                onValueChange={(val) => {
                  setHoldUnitSelection(val);
                  if (val.startsWith("res:")) {
                    const res = (reservations || []).find((r) => r.id === val.replace("res:", ""));
                    if (res) {
                      setHoldTenantName(res.tenantName || "");
                      setHoldPropertyName(res.property || "");
                      setHoldUnitRef(res.unit || "");
                      if (res.tokenAmount) setHoldAmount(String(res.tokenAmount));
                    }
                  } else if (val.startsWith("unit:")) {
                    const u = (units || []).find((unit) => unit.id === val.replace("unit:", ""));
                    if (u) {
                      setHoldPropertyName(u.property);
                      setHoldUnitRef(u.unit);
                    }
                  }
                }}
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Select an Available Unit or Pending Reservation" />
                </SelectTrigger>
                <SelectContent>
                  {(reservations || [])
                    .filter((r) => r.status === "reserved")
                    .map((r) => (
                      <SelectItem key={`res:${r.id}`} value={`res:${r.id}`}>
                        [Reservation] {r.tenantName} · {r.unit} ({r.property}) · Valid until {r.validUntil}
                      </SelectItem>
                    ))}
                  {(units || [])
                    .filter((u) => u.status === "Available")
                    .map((u) => (
                      <SelectItem key={`unit:${u.id}`} value={`unit:${u.id}`}>
                        [Available Unit] {u.property} — {u.unit} (QR {u.rent?.toLocaleString()}/mo)
                      </SelectItem>
                    ))}
                  {(units || [])
                    .filter((u) => u.status !== "Available")
                    .map((u) => (
                      <SelectItem key={`unit:${u.id}`} value={`unit:${u.id}`}>
                        [{u.status}] {u.property} — {u.unit}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {/* Tenant, Property, Unit Details */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Prospective Tenant <span className="text-destructive">*</span></Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="e.g. Mr. Kasun Priyanka"
                  value={holdTenantName}
                  onChange={(e) => setHoldTenantName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Property</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="e.g. Al Ameen Residence 40"
                  value={holdPropertyName}
                  onChange={(e) => setHoldPropertyName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Unit Number / Code <span className="text-destructive">*</span></Label>
                <Input
                  className="h-8 text-xs font-mono"
                  placeholder="e.g. OS40-GF2"
                  value={holdUnitRef}
                  onChange={(e) => setHoldUnitRef(e.target.value)}
                />
              </div>
            </div>

            {/* Hold Token Amount & Payment Mode Row */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Hold / Token Amount (QAR) <span className="text-destructive">*</span></Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  className="h-8 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400"
                  placeholder="2000"
                  value={holdAmount}
                  onChange={(e) => setHoldAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Payment Mode <span className="text-destructive">*</span></Label>
                <Select value={holdPaymentMode} onValueChange={(v) => setHoldPaymentMode(v as typeof holdPaymentMode)}>
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash In Hand (12100)</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer (12000)</SelectItem>
                    <SelectItem value="Cheque">Cheque / PDC In Hand (12900)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Collection Date</Label>
                <Input type="date" className="h-8 text-xs" value={holdDate} onChange={(e) => setHoldDate(e.target.value)} />
              </div>
            </div>

            {/* Cashier / Receiving Staff (Finance) */}
            <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Cashier / Receiving Staff (Finance) <span className="text-destructive">*</span></Label>
                <Select value={holdCashierStaff} onValueChange={setHoldCashierStaff}>
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Select Finance Staff" /></SelectTrigger>
                  <SelectContent>
                    {financeStaffList.map((staff) => (
                      <SelectItem key={staff} value={staff}>
                        {staff}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-muted-foreground">Officer accountable for receiving the reservation advance.</p>
              </div>

              {/* Mode-Specific Fields */}
              {holdPaymentMode === "Bank Transfer" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Receiving / Tenant Bank</Label>
                    <Input className="h-8 text-xs" value={holdBankName} onChange={(e) => setHoldBankName(e.target.value)} placeholder="e.g. QNB, CBQ, QIB" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Bank Transfer Reference No.</Label>
                    <Input className="h-8 text-xs font-mono" value={holdTransferRef} onChange={(e) => setHoldTransferRef(e.target.value)} placeholder="e.g. TRF-QNB-2026-0987" />
                  </div>
                </div>
              )}

              {holdPaymentMode === "Cheque" && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Cheque No.</Label>
                    <Input className="h-8 text-xs font-mono" value={holdChequeNo} onChange={(e) => setHoldChequeNo(e.target.value)} placeholder="e.g. CHQ-77889" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Issuing Bank</Label>
                    <Input className="h-8 text-xs" value={holdChequeBank} onChange={(e) => setHoldChequeBank(e.target.value)} placeholder="e.g. CBQ, QNB" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Cheque Maturity Date</Label>
                    <Input type="date" className="h-8 text-xs" value={holdChequeDate} onChange={(e) => setHoldChequeDate(e.target.value)} />
                  </div>
                </div>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Notes / Reservation Remarks (Optional)</Label>
              <Textarea
                className="text-xs resize-none"
                rows={2}
                placeholder="e.g. Token advance to hold flat until agreement signing next week…"
                value={holdNotes}
                onChange={(e) => setHoldNotes(e.target.value)}
              />
            </div>

            {/* GL Double Entry Preview */}
            <div className="rounded-lg border bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40 p-3 space-y-2">
              <p className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                Automatic Double-Entry GL Posting (GL 21100001)
              </p>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 bg-background/80 rounded px-2 py-1.5 border">
                  <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">Debit</span>
                  <span className="font-mono text-[10px] font-bold text-blue-700">
                    {holdPaymentMode === "Cash" ? "GL 12100" : holdPaymentMode === "Bank Transfer" ? "GL 12000" : "GL 12900"}
                  </span>
                  <span className="text-xs">
                    {holdPaymentMode === "Cash"
                      ? "Cash In Hand"
                      : holdPaymentMode === "Bank Transfer"
                      ? "Bank Operating Account"
                      : "PDC / Cheque In Hand"}
                  </span>
                </div>
                <div className="flex items-center gap-2 bg-background/80 rounded px-2 py-1.5 border">
                  <ArrowDownLeft className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">Credit</span>
                  <span className="font-mono text-[10px] font-bold text-emerald-700">GL 21100001</span>
                  <span className="text-xs">Reservation Advance Liability (Default Refundable)</span>
                </div>
              </div>
              {holdAmount && parseFloat(holdAmount) > 0 && (
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-mono font-bold text-right">
                  QAR {parseFloat(holdAmount).toLocaleString()}
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => setHoldOpen(false)} disabled={holdLoading}>
              Cancel
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              onClick={() => void runSave(handleCollectHold)}
              disabled={holdLoading || !holdTenantName || !holdUnitRef || !holdAmount}
            >
              {holdLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                  Holding Unit &amp; Posting…
                </>
              ) : (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5" />
                  Collect Token &amp; Issue Receipt
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReceiptModal open={receiptOpen} onOpenChange={setReceiptOpen} data={receiptData} />
    </>
  );
}
