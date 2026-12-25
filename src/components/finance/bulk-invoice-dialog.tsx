import { showDate } from "@/lib/date-utils";
import { kvStore } from "@/lib/kv-store";
import React, { useState, useMemo, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Building2, Users, Calendar, CheckCircle2,
  Download, Printer, Sparkles, CheckSquare, Square,
  Building, UserCheck
} from "lucide-react";
import { toast } from "sonner";
import { useAppData } from "@/lib/app-data-context";
import { useFinanceStore, isPostingPeriodClosed, type ReceivableInvoice } from "@/lib/finance/finance-store";
import { getDayBasedRentFreeDays, calculateContractPeriodMonthlyRevenue, parseDateFlexible } from "@/lib/finance/revenue-engine";
import { REVENUE_GL_OPTIONS, useGlAccountOptions } from "@/lib/finance/gl-account-options";
import { getDocumentBranding } from "@/lib/document-branding";
import { AL_AMEEN_PAGE1_HEADER_BASE64 } from "@/lib/header-banner-base64";
import { billingEndDate, isLeaseBillableInMonth } from "@/lib/lease-availability";

interface BulkInvoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultMode?: "property" | "customer";
  initialProperty?: string;
  initialCustomerId?: string;
  onSuccess?: (generatedCount: number, totalAmount: number) => void;
}

interface BatchItem {
  id: string;
  selected: boolean;
  unit: string;
  tenant: string;
  customerId?: string;
  leaseId?: string;
  property: string;
  leaseNumber?: string;
  baseRent: number;
  amount: number;
  stream: string;
  accountCode: string;
  invoiceNo: string;
  status: "ready" | "generated";
  isRentFree?: boolean;
  concessionNote?: string;
  alreadyBilled?: boolean;
  existingInvoiceNo?: string;
  /** Set when this lease runs during the billing month (used to combine a renewal with the lease it replaces). */
  inMonth?: boolean;
  startDate?: string;
}

function getConcessionBillingStatus(
  l: any,
  issueDateStr: string
): { isFree: boolean; note?: string; overrideAmt?: number } {
  const graceDays = Number(l?.gracePeriodDays ?? l?.grace_period_days ?? 0);
  const startStr = l?.startDate || l?.commencement_date;
  const endStr = l?.endDate || l?.expiry_date;

  // The lease "grace period" is a late-payment grace (defaults to 7 days) - it is NOT free rent.
  // Only an explicit rent-free period (has_rent_free) may zero an invoice, so grace never does.
  if (false && graceDays > 0 && startStr) {
    const sDate = new Date(startStr);
    const bDate = new Date(issueDateStr || new Date().toISOString());
    const graceEnd = new Date(sDate.getTime() + graceDays * 86400000);
    if (bDate >= sDate && bDate <= graceEnd) {
      return {
        isFree: true,
        note: `Grace Period Concession (${graceDays} Days Fit-Out / Move-In: QR 0.00)`,
        overrideAmt: 0,
      };
    }
  }

  const hasRentFree = Boolean(
    l?.hasRentFree ??
    l?.has_rent_free ??
    l?.rent_free_period_days ??
    l?.rentFreeDays
  );

  // Day-based free period (< 1 month): handled by proration from the rent start date.
  if (getDayBasedRentFreeDays({ ...l, rentFreeDays: l?.rentFreeDays ?? l?.rent_free_period_days, hasRentFree: l?.hasRentFree ?? l?.has_rent_free })) {
    return { isFree: false };
  }

  if (!hasRentFree) return { isFree: false };

  const rfPosition = l?.rentFreePosition ?? l?.rent_free_position ?? "FIRST_MONTH";

  if (!startStr) {
    return { isFree: true, note: "Rent-Free Concession (QR 0.00)", overrideAmt: 0 };
  }

  const sDate = new Date(startStr);
  const bDate = new Date(issueDateStr || new Date().toISOString());

  // Month 1 Concession check: same year and month as lease start
  if (rfPosition === "FIRST_MONTH") {
    const isFirstMonth = sDate.getFullYear() === bDate.getFullYear() && sDate.getMonth() === bDate.getMonth();
    if (isFirstMonth) {
      return {
        isFree: true,
        note: "Rent-Free Concession: Month 1 of 13 (Move-in Incentive)",
        overrideAmt: 0,
      };
    }
  } else if (rfPosition === "LAST_MONTH" && endStr) {
    // Month 13 Concession check: same year and month as lease expiry
    const eDate = new Date(endStr);
    const isLastMonth = eDate.getFullYear() === bDate.getFullYear() && eDate.getMonth() === bDate.getMonth();
    if (isLastMonth) {
      return {
        isFree: true,
        note: "Rent-Free Concession: Month 13 of 13 (Completion Concession)",
        overrideAmt: 0,
      };
    }
  }

  return { isFree: false };
}

function formatQarAmount(amount: number): string {
  return amount.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function extractTargetMonthKey(billingPeriodStr?: string, issueDateStr?: string): string {
  if (billingPeriodStr) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const parts = billingPeriodStr.toLowerCase().split(/\s+/);
    let y: number | null = null;
    let m: number | null = null;
    for (const p of parts) {
      const yr = parseInt(p, 10);
      if (yr >= 2000 && yr <= 2099) y = yr;
      const mIdx = months.findIndex(name => p.startsWith(name));
      if (mIdx !== -1) m = mIdx + 1;
    }
    if (y && m) {
      return `${y}-${String(m).padStart(2, "0")}`;
    }
    const match = billingPeriodStr.match(/(\d{4})[-/](\d{1,2})/);
    if (match) return `${match[1]}-${match[2].padStart(2, "0")}`;
  }
  if (issueDateStr) {
    const d = parseDateFlexible(issueDateStr);
    if (d) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    }
    const clean = issueDateStr.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  }
  return new Date().toISOString().slice(0, 7);
}


/** Same person even when the lease carries the name with a different title/punctuation, or no customer id. */
const normPersonName = (n: any) => String(n ?? "").toLowerCase().replace(/^(ms\.|mr\.|mrs\.|dr\.|m\/s\.?)\s*/i, "").replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
const leaseBelongsTo = (l: any, ids: any[], name: string) =>
  ids.some((i) => i && l.customerId && String(l.customerId) === String(i)) ||
  l.tenantName === name ||
  (!!normPersonName(name) && normPersonName(l.tenantName) === normPersonName(name));

/**
 * A unit can have two leases in one month (a renewal starts mid-month, so the old lease covers the first days and
 * the renewal the rest). The tenant gets one invoice for the unit and month that adds the parts together; the
 * leases that do not touch the month are dropped so the unit is not listed twice.
 */
function combineLeasesPerUnit(items: BatchItem[]): BatchItem[] {
  const byUnit = new Map<string, BatchItem[]>();
  for (const it of items) {
    const k = `${it.property}|${it.unit}`.trim().toLowerCase();
    byUnit.set(k, [...(byUnit.get(k) || []), it]);
  }
  const out: BatchItem[] = [];
  const done = new Set<string>();
  for (const it of items) {
    const k = `${it.property}|${it.unit}`.trim().toLowerCase();
    const group = byUnit.get(k) || [it];
    if (group.length < 2 || group.every((g) => g.leaseId === undefined)) { out.push(it); continue; }
    if (done.has(k)) continue;
    done.add(k);
    const live = group.filter((g) => g.inMonth);
    if (live.length === 0) { out.push(group[group.length - 1]); continue; }
    if (live.length === 1) { out.push(live[0]); continue; }
    // Latest lease first: its tenant, lease number and rent lead the combined row.
    const sorted = [...live].sort((a, b) => String(b.startDate || "").localeCompare(String(a.startDate || "")));
    const lead = sorted[0];
    out.push({
      ...lead,
      amount: Math.round(live.reduce((s, g) => s + g.amount, 0) * 100) / 100,
      selected: live.every((g) => !g.alreadyBilled),
      concessionNote: `Renewal in month: ${sorted.map((g) => `${g.leaseNumber} ${g.concessionNote || ""}`.trim()).reverse().join(" + ")}`,
    });
  }
  return out;
}

export function BulkInvoiceDialog({
  open,
  onOpenChange,
  defaultMode = "property",
  initialProperty = "",
  initialCustomerId = "",
  onSuccess,
}: BulkInvoiceDialogProps) {
  const { leases, units, customers, vouchers: appVouchers } = useAppData();
  const { receivableInvoices, vouchers: storeVouchers, addReceivableInvoice, addBulkReceivableInvoices } = useFinanceStore();
  const branding = useMemo(() => getDocumentBranding(), []);
  const bannerUrl = branding.headerImageUrl || AL_AMEEN_PAGE1_HEADER_BASE64;

  const findExistingInvoiceForUnitPeriod = React.useCallback((unitStr: string, propertyStr: string, targetMonthKey: string, customerStr = ""): { alreadyBilled: boolean; existingRef?: string } => {
    const cleanU = (unitStr || "").trim().toLowerCase();
    const cleanP = (propertyStr || "").trim().toLowerCase();
    if (!cleanU || !targetMonthKey) return { alreadyBilled: false };
    // An invoice belongs to one property + unit + customer; it only counts as a duplicate when all three agree.
    const normName = (x: any) => String(x || "").toLowerCase().replace(/^(ms\.|mr\.|mrs\.|dr\.|m\/s\.?)\s*/i, "").replace(/[^a-z0-9]/g, "");
    const cleanC = normName(customerStr);
    const sameCustomer = (other: any) => { const o = normName(other); return !cleanC || !o || o === cleanC; };

    const matchingInv = receivableInvoices.find(inv => {
      const invU = (inv.unit || "").trim().toLowerCase();
      const invP = (inv.property || "").trim().toLowerCase();
      if (invU !== cleanU) return false;
      if (cleanP && invP !== cleanP) return false;
      if (!sameCustomer(inv.tenant)) return false;
      const invPeriod = extractTargetMonthKey(inv.billingPeriod, inv.date);
      return invPeriod === targetMonthKey || inv.billingPeriod === targetMonthKey || (inv.date || "").startsWith(targetMonthKey);
    });
    if (matchingInv) {
      return { alreadyBilled: true, existingRef: matchingInv.invoice_no };
    }

    const combinedVouchers = [...(storeVouchers || []), ...(appVouchers || [])];
    const matchingVch = combinedVouchers.find((v: any) => {
      const vNo = String(v.voucher_no || v.receiptNo || "").trim();
      const vCredit = String(v.credit_code || v.credit || "").toLowerCase();
      const vName = String(v.name || "").toLowerCase();
      const isRentInvoiceOrRev =
        vNo.toUpperCase().startsWith("INV-") ||
        vCredit.includes("41100") ||
        vCredit.includes("rental revenue") ||
        (vName.includes("monthly rental") && vName.includes("invoice"));
      if (!isRentInvoiceOrRev) return false;

      const vUnit = String(v.unit_ref || v.unit || "").trim().toLowerCase();
      const unitMatched = vUnit ? vUnit === cleanU : vName.includes(`(${cleanU})`) || vName.includes(` ${cleanU}`);
      if (!unitMatched) return false;
      // Unit names (Flat01...) repeat across properties, so a voucher for another property is not a match.
      const vProp = String(v.property_name || v.property || "").trim().toLowerCase();
      if (cleanP && vProp !== cleanP) return false;
      if (!sameCustomer(v.tenant_name || v.tenant)) return false;

      const vDateStr = String(v.date || v.period || "");
      const vPeriod = extractTargetMonthKey(undefined, vDateStr);
      return vPeriod === targetMonthKey || vDateStr.startsWith(targetMonthKey);
    });
    if (matchingVch) {
      return { alreadyBilled: true, existingRef: String((matchingVch as any).voucher_no || (matchingVch as any).receiptNo || "Ledger Invoice") };
    }

    return { alreadyBilled: false };
  }, [receivableInvoices, storeVouchers, appVouchers]);

  const [activeTab, setActiveTab] = useState<"property" | "customer">(defaultMode);

  // Common date settings
  const todayStr = useMemo(() => new Date().toISOString().split("T")[0], []);
  const defaultDueDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  }, []);

  const [issueDate, setIssueDate] = useState<string>(todayStr);
  const [dueDate, setDueDate] = useState<string>(defaultDueDate);
  const [billingPeriod, setBillingPeriod] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const billingPeriodLabel = useMemo(() => {
    const [year, month] = billingPeriod.split("-");
    const monthIndex = Number(month) - 1;
    const monthName = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][monthIndex];
    return `${monthName || month} ${year}`;
  }, [billingPeriod]);

  // ──────────────────────────────────────────────────────────────────────────
  // PROPERTY-WISE STATE
  // ──────────────────────────────────────────────────────────────────────────
  const propertiesList = useMemo(() => {
    const set = new Set<string>();
    units.forEach(u => { if (u.property) set.add(u.property); });
    leases.forEach(l => { if (l.property) set.add(l.property); });

    return Array.from(set).sort();
  }, [units, leases]);

  const [selectedProperty, setSelectedProperty] = useState<string>(initialProperty || propertiesList[0] || "");
  // Revenue stream choices come from the chart of accounts (all 4xxxx revenue ledgers).
  useGlAccountOptions();
  const REVENUE_STREAMS = REVENUE_GL_OPTIONS.map((o) => ({ code: o.value, label: o.label }));
  const [propertyStream, setPropertyStream] = useState<string>("");
  const [propertyPricingMode, setPropertyPricingMode] = useState<"lease" | "fixed">("lease");
  const [propertyFixedAmount, setPropertyFixedAmount] = useState<string>("350");

  // Property units items
  const [propertyBatchItems, setPropertyBatchItems] = useState<BatchItem[]>([]);

  // ──────────────────────────────────────────────────────────────────────────
  // CUSTOMER-WISE STATE
  // ──────────────────────────────────────────────────────────────────────────
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(initialCustomerId || "");
  const [customerStream, setCustomerStream] = useState<string>("");
  const [customerPricingMode, setCustomerPricingMode] = useState<"lease" | "fixed">("lease");
  const [customerFixedAmount, setCustomerFixedAmount] = useState<string>("500");

  // Default both selectors to the rental revenue ledger (411…) once the chart of accounts has loaded.
  const defaultStream = (REVENUE_STREAMS.find((s) => s.code.startsWith("411")) || REVENUE_STREAMS[0])?.label || "";
  useEffect(() => {
    if (!defaultStream) return;
    setPropertyStream((v) => v || defaultStream);
    setCustomerStream((v) => v || defaultStream);
  }, [defaultStream]);
  const [customerBatchItems, setCustomerBatchItems] = useState<BatchItem[]>([]);

  // Batch Result modal
  const [batchResult, setBatchResult] = useState<{
    count: number;
    totalAmount: number;
    invoices: ReceivableInvoice[];
  } | null>(null);

  // Sync initial props
  useEffect(() => {
    if (initialProperty) setSelectedProperty(initialProperty);
    if (initialCustomerId) setSelectedCustomerId(initialCustomerId);
    if (defaultMode) setActiveTab(defaultMode);
  }, [initialProperty, initialCustomerId, defaultMode]);

  // ──────────────────────────────────────────────────────────────────────────
  // BUILD PROPERTY ITEMS
  // ──────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!selectedProperty) return;

    // Find all units and leases for this property
    const propUnits = units.filter(u => u.property === selectedProperty);
    const monthForFilter = extractTargetMonthKey(billingPeriod, issueDate);
    const propLeases = leases.filter(l => l.property === selectedProperty && isLeaseBillableInMonth(l, monthForFilter));
    const unitsWithLeaseHistory = new Set(
      leases.filter(l => l.property === selectedProperty).map(l => l.unit.trim().toLowerCase())
    );

    const items: BatchItem[] = [];
    const usedUnits = new Set<string>();
    const targetMonthKey = extractTargetMonthKey(billingPeriod, issueDate);

    // First use leases (has tenant, rent, lease #)
    propLeases.forEach((l, idx) => {
      usedUnits.add(l.unit);
      const baseRent = Number(l.monthlyRent) || 0;
      const concession = getConcessionBillingStatus(l, `${targetMonthKey}-01`);
      const isConcession = concession.isFree && propertyPricingMode === "lease";
      const proration = calculateContractPeriodMonthlyRevenue({
        startDate: l.startDate,
        rentFreeDays: getDayBasedRentFreeDays(l),
        endDate: billingEndDate(l),
        monthlyRent: baseRent,
        targetMonth: targetMonthKey,
      });

      let prorationNote: string | undefined = undefined;
      let effectiveRent = proration?.recognizedRevenue ?? 0;

      if (propertyPricingMode === "lease") {
        if (isConcession) {
          effectiveRent = 0;
        } else if (proration) {
          effectiveRent = proration.recognizedRevenue;
          if (!proration.isFullMonth && proration.applicableDays > 0) {
            prorationNote = `Prorated: ${proration.applicableDays}/${proration.totalDaysInMonth} days (${proration.periodStart} to ${proration.periodEnd})`;
          }
        }
      } else {
        const monthlyAmount = parseFloat(propertyFixedAmount) || baseRent;
        effectiveRent = proration ? Math.round(monthlyAmount * proration.applicableDays / 30 * 100) / 100 : 0;
      }
      const amt = effectiveRent;
      const stream = isConcession ? "41100 - Rental Revenue (Rent-Free Concession Period)" : propertyStream;
      const unitClean = l.unit.replace(/[^\w]/g, "").slice(-4);
      const propCode = selectedProperty.slice(0, 4).toUpperCase().replace(/\s/g, "") + ((selectedProperty.match(/(\d+)\s*$/) || [])[1] || "");
      const invNo = `INV-${new Date().getFullYear()}-${propCode}-${unitClean || idx + 101}`;
      const { alreadyBilled, existingRef } = findExistingInvoiceForUnitPeriod(l.unit, selectedProperty, targetMonthKey, l.tenantName || (l as any).tenant_name || "");

      items.push({
        id: `prop-batch-${l.id || idx}`,
        selected: Boolean(proration) && !alreadyBilled,
        inMonth: Boolean(proration),
        startDate: l.startDate,
        unit: l.unit,
        tenant: l.tenantName || "Occupied Tenant",
        customerId: l.customerId,
        leaseId: l.id,
        property: selectedProperty,
        leaseNumber: l.contractNumber || `LS-${l.id.slice(-4)}`,
        baseRent,
        amount: amt,
        stream: stream,
        accountCode: stream.split(/\s+/)[0] || "41100",
        invoiceNo: invNo,
        status: "ready",
        isRentFree: isConcession,
        alreadyBilled,
        existingInvoiceNo: existingRef,
        concessionNote: !proration ? "Outside selected billing month" : alreadyBilled ? `Already Invoiced (${existingRef || targetMonthKey})` : (prorationNote || concession.note),
      });
    });

    // Also include occupied units without explicit lease record
    propUnits.forEach((u, idx) => {
      const unitStatus = String(u.status || "").toLowerCase();
      const isVacant = unitStatus === "available" || unitStatus === "vacant" || unitStatus.includes("maintenance");
      if (
        !usedUnits.has(u.unit) &&
        !unitsWithLeaseHistory.has(u.unit.trim().toLowerCase()) &&
        !isVacant &&
        (unitStatus === "occupied" || (u as any).currentTenant)
      ) {
        const baseRent = Number(u.rent) || 5000;
        const amt = propertyPricingMode === "lease" ? baseRent : (parseFloat(propertyFixedAmount) || baseRent);
        const unitClean = u.unit.replace(/[^\w]/g, "").slice(-4);
        const propCode = selectedProperty.slice(0, 4).toUpperCase().replace(/\s/g, "") + ((selectedProperty.match(/(\d+)\s*$/) || [])[1] || "");
        const invNo = `INV-${new Date().getFullYear()}-${propCode}-${unitClean || idx + 201}`;
        const { alreadyBilled, existingRef } = findExistingInvoiceForUnitPeriod(u.unit, selectedProperty, targetMonthKey, String((u as any).currentTenant || ""));

        items.push({
          id: `prop-unit-batch-${u.id || idx}`,
          selected: !alreadyBilled,
          unit: u.unit,
          tenant: (u as any).currentTenant || "Resident Tenant",
          property: selectedProperty,
          baseRent,
          amount: amt,
          stream: propertyStream,
          accountCode: propertyStream.split(/\s+/)[0] || "41100",
          invoiceNo: invNo,
          status: "ready",
          alreadyBilled,
          existingInvoiceNo: existingRef,
          concessionNote: alreadyBilled ? `Already Invoiced (${existingRef || targetMonthKey})` : undefined,
        });
      }
    });

    setPropertyBatchItems(combineLeasesPerUnit(items));
  }, [selectedProperty, units, leases, propertyStream, propertyPricingMode, propertyFixedAmount, billingPeriod, issueDate, receivableInvoices, findExistingInvoiceForUnitPeriod]);

  // ──────────────────────────────────────────────────────────────────────────
  // BUILD CUSTOMER ITEMS
  // ──────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const targetMonthKey = extractTargetMonthKey(billingPeriod, issueDate);
    // If a specific customer is chosen, find all their units/leases
    if (selectedCustomerId) {
      const cust = customers.find(c => String(c.id) === selectedCustomerId || c.name === selectedCustomerId || c.customerId === selectedCustomerId);
      const custName = cust?.name || selectedCustomerId;

      const custLeases = leases.filter(l =>
        isLeaseBillableInMonth(l, targetMonthKey) && leaseBelongsTo(l, [selectedCustomerId, cust?.id, (cust as any)?.customerId], custName)
      );
      const hasLeaseHistory = leases.some(l =>
        leaseBelongsTo(l, [selectedCustomerId, cust?.id, (cust as any)?.customerId], custName)
      );

      const items: BatchItem[] = [];
      if (custLeases.length > 0) {
        custLeases.forEach((l, idx) => {
          const baseRent = Number(l.monthlyRent) || 0;
          const proration = calculateContractPeriodMonthlyRevenue({
            startDate: l.startDate,
            rentFreeDays: getDayBasedRentFreeDays(l),
            endDate: billingEndDate(l),
            monthlyRent: baseRent,
            targetMonth: targetMonthKey,
          });
          const concession = getConcessionBillingStatus(l, `${targetMonthKey}-01`);
          const isConcession = concession.isFree && customerPricingMode === "lease";

          let prorationNote: string | undefined = undefined;
          let effectiveRent = proration?.recognizedRevenue ?? 0;

          if (customerPricingMode === "lease") {
            if (isConcession) {
              effectiveRent = 0;
            } else if (proration) {
              effectiveRent = proration.recognizedRevenue;
              if (!proration.isFullMonth && proration.applicableDays > 0) {
                prorationNote = `Prorated: ${proration.applicableDays}/${proration.totalDaysInMonth} days (${proration.periodStart} to ${proration.periodEnd})`;
              }
            }
          } else {
            const monthlyAmount = parseFloat(customerFixedAmount) || baseRent;
            effectiveRent = proration ? Math.round(monthlyAmount * proration.applicableDays / 30 * 100) / 100 : 0;
          }
          const amt = effectiveRent;
          const { alreadyBilled, existingRef } = findExistingInvoiceForUnitPeriod(l.unit, l.property || "", targetMonthKey, l.tenantName || (l as any).tenant_name || "");
          const stream = isConcession ? "41100 - Rental Revenue (Rent-Free Concession Period)" : customerStream;
          const custCode = (cust?.customerId || cust?.id || idx).toString().slice(-4).toUpperCase();
          const invNo = `INV-CUST-${custCode}-${idx + 101}`;

          items.push({
            id: `cust-lease-${l.id || idx}`,
            selected: Boolean(proration) && !alreadyBilled,
            inMonth: Boolean(proration),
            startDate: l.startDate,
            unit: l.unit,
            tenant: custName,
            customerId: cust?.customerId || cust?.id,
            leaseId: l.id,
            property: l.property,
            leaseNumber: l.contractNumber || `LS-${l.id.slice(-4)}`,
            baseRent,
            amount: amt,
            stream: stream,
            accountCode: stream.split(/\s+/)[0] || "41100",
            invoiceNo: invNo,
            status: "ready",
            isRentFree: isConcession,
            alreadyBilled,
            existingInvoiceNo: existingRef,
            concessionNote: !proration ? "Outside selected billing month" : alreadyBilled ? `Already Invoiced (${existingRef || targetMonthKey})` : (prorationNote || concession.note),
          });
        });
      } else if (!hasLeaseHistory) {
        // Strict: Only include if customer record itself has real property & unit (no fake fallbacks)
        const custProp = (cust as any)?.property;
        const custUnit = (cust as any)?.unit;
        if (custProp && custUnit) {
          const { alreadyBilled, existingRef } = findExistingInvoiceForUnitPeriod(custUnit, custProp, targetMonthKey, (cust as any)?.name || "");
          const baseRent = Number((cust as any)?.rent) || 0;
          const amt = customerPricingMode === "lease" ? baseRent : (parseFloat(customerFixedAmount) || baseRent);
          items.push({
            id: `cust-default-${Date.now()}`,
            selected: !alreadyBilled,
            unit: custUnit,
            tenant: custName,
            customerId: cust?.customerId || cust?.id,
            property: custProp,
            baseRent,
            amount: amt,
            stream: customerStream,
            accountCode: customerStream.split(/\s+/)[0] || "41100",
            invoiceNo: `INV-CUST-${Math.floor(1000 + Math.random() * 9000)}`,
            status: "ready",
            alreadyBilled,
            existingInvoiceNo: existingRef,
            concessionNote: alreadyBilled ? `Already Invoiced (${existingRef || targetMonthKey})` : undefined,
          });
        }
      }
      // A renewal that starts mid-month: one invoice per unit that adds the old and the renewed lease together.
      setCustomerBatchItems(combineLeasesPerUnit(items));
    } else {
      // All customers batch (multi-customer billing)
      const activeCustomers = customers.filter(c => leases.some(l => l.customerId === c.id || l.tenantName === c.name) || Boolean((c as any).property && (c as any).unit)).slice(0, 15);
      const items: BatchItem[] = activeCustomers.map((c, idx) => {
        // The customer's lease that runs in the billing month (the latest one if a renewal overlaps it), else the first.
        const mine = leases.filter(l =>
          isLeaseBillableInMonth(l, targetMonthKey) && leaseBelongsTo(l, [c.id, (c as any).customerId], c.name)
        );
        const mStart = `${targetMonthKey}-01`, mEnd = `${targetMonthKey}-31`;
        const running = mine.filter(l => String(l.startDate || "") <= mEnd && String(billingEndDate(l) || "9999") >= mStart)
          .sort((a, b) => String(b.startDate || "").localeCompare(String(a.startDate || "")));
        const lease = running[0];
        const baseRent = lease ? Number(lease.monthlyRent) : 0;
        const unitVal = lease?.unit || (c as any).unit || "Unit 1";
        const propVal = lease?.property || (c as any).property || "";
        const { alreadyBilled, existingRef } = findExistingInvoiceForUnitPeriod(unitVal, propVal, targetMonthKey, c.name);
        const proration = lease ? calculateContractPeriodMonthlyRevenue({
          startDate: lease.startDate,
          rentFreeDays: getDayBasedRentFreeDays(lease),
          endDate: billingEndDate(lease),
          monthlyRent: baseRent,
          targetMonth: targetMonthKey,
        }) : null;
        // A renewal starting mid-month: the earlier lease of the same unit owes its own days of that month too.
        const sameUnitRunning = lease
          ? running.filter(l => l.unit === lease.unit && l.property === lease.property)
          : [];
        const amt = lease && proration
          ? Math.round(sameUnitRunning.reduce((sum, l) => {
              const pr = calculateContractPeriodMonthlyRevenue({
                startDate: l.startDate,
                rentFreeDays: getDayBasedRentFreeDays(l),
                endDate: billingEndDate(l),
                monthlyRent: Number(l.monthlyRent) || 0,
                targetMonth: targetMonthKey,
              });
              if (!pr) return sum;
              return sum + (customerPricingMode === "lease"
                ? pr.recognizedRevenue
                : (parseFloat(customerFixedAmount) || Number(l.monthlyRent) || 0) * pr.applicableDays / 30);
            }, 0) * 100) / 100
          : 0;
        const custCode = (c.customerId || c.id || idx).toString().slice(-4).toUpperCase();
        return {
          id: `cust-multi-${c.id || idx}`,
          selected: Boolean(proration) && !alreadyBilled,
          unit: unitVal,
          tenant: c.name,
          customerId: c.customerId || c.id,
          leaseId: lease?.id,
          property: propVal,
          leaseNumber: lease?.contractNumber || `LS-${idx + 101}`,
          baseRent,
          amount: amt,
          stream: customerStream,
          accountCode: customerStream.split(/\s+/)[0] || "41100",
          invoiceNo: `INV-CUST-${custCode}-${idx + 101}`,
          status: "ready",
          alreadyBilled,
          existingInvoiceNo: existingRef,
          concessionNote: !proration ? "Outside selected billing month" : alreadyBilled ? `Already Invoiced (${existingRef || targetMonthKey})` : undefined,
        };
      });
      setCustomerBatchItems(items);
    }
  }, [selectedCustomerId, customers, leases, customerStream, customerPricingMode, customerFixedAmount, billingPeriod, issueDate, receivableInvoices, findExistingInvoiceForUnitPeriod]);

  // ──────────────────────────────────────────────────────────────────────────
  // TOGGLES & AMOUNTS
  // ──────────────────────────────────────────────────────────────────────────
  const toggleSelectAllProperty = (checked: boolean) => {
    setPropertyBatchItems(prev => prev.map(item => ({
      ...item,
      selected: item.alreadyBilled ? false : checked,
    })));
  };

  const toggleSelectPropertyItem = (id: string) => {
    setPropertyBatchItems(prev => prev.map(item => {
      if (item.id !== id) return item;
      if (item.alreadyBilled) {
        toast.error(`Cannot select ${item.unit}: Invoice (${item.existingInvoiceNo || "Existing"}) already generated for ${billingPeriodLabel}.`);
        return { ...item, selected: false };
      }
      return { ...item, selected: !item.selected };
    }));
  };

  const updatePropertyItemAmount = (id: string, newAmt: number) => {
    setPropertyBatchItems(prev => prev.map(item => item.id === id ? { ...item, amount: newAmt } : item));
  };

  const toggleSelectAllCustomer = (checked: boolean) => {
    setCustomerBatchItems(prev => prev.map(item => ({
      ...item,
      selected: item.alreadyBilled ? false : checked,
    })));
  };

  const toggleSelectCustomerItem = (id: string) => {
    setCustomerBatchItems(prev => prev.map(item => {
      if (item.id !== id) return item;
      if (item.alreadyBilled) {
        toast.error(`Cannot select ${item.unit}: Invoice (${item.existingInvoiceNo || "Existing"}) already generated for ${billingPeriodLabel}.`);
        return { ...item, selected: false };
      }
      return { ...item, selected: !item.selected };
    }));
  };

  const updateCustomerItemAmount = (id: string, newAmt: number) => {
    setCustomerBatchItems(prev => prev.map(item => item.id === id ? { ...item, amount: newAmt } : item));
  };

  // ──────────────────────────────────────────────────────────────────────────
  // METRICS
  // ──────────────────────────────────────────────────────────────────────────
  const currentItems = (activeTab === "property" ? propertyBatchItems : customerBatchItems)
    .filter((item) => item.concessionNote !== "Outside selected billing month");
  const billableItemsCount = useMemo(() => currentItems.filter(i => !i.alreadyBilled).length, [currentItems]);
  const selectedItems = useMemo(() => currentItems.filter(i => i.selected && !i.alreadyBilled), [currentItems]);
  const totalAmountSelected = useMemo(
    () => selectedItems.reduce((totalCents, item) => totalCents + Math.round((Number(item.amount) || 0) * 100), 0) / 100,
    [selectedItems],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // GENERATE BULK INVOICES
  // ──────────────────────────────────────────────────────────────────────────
  const handleGenerateBulk = () => {
    const periodCheck = isPostingPeriodClosed(issueDate);
    if (periodCheck.closed) {
      toast.error(`Cannot generate invoices: Accounting period ${periodCheck.periodName} is CLOSED.`);
      return;
    }
    const targetMonthKey = extractTargetMonthKey(billingPeriod, issueDate);
    const eligibleItems = selectedItems.filter(item => {
      if (item.alreadyBilled) return false;
      const check = findExistingInvoiceForUnitPeriod(item.unit, item.property, targetMonthKey, item.tenant);
      return !check.alreadyBilled;
    });

    if (eligibleItems.length === 0) {
      toast.error("All selected units have already been invoiced for this period, or no eligible units are selected.");
      return;
    }

    const newInvoices: Omit<ReceivableInvoice, "id" | "status">[] = eligibleItems.map(item => ({
      invoice_no: item.invoiceNo,
      tenant: item.tenant,
      property: item.property,
      unit: item.unit,
      date: issueDate,
      due_date: dueDate,
      stream: item.isRentFree ? `Monthly Rental - Concession Period (${item.concessionNote || 'Rent-Free Concession'})` : item.stream,
      account_code: item.accountCode,
      amount: Math.round(item.amount * 100) / 100,
      customerId: item.customerId,
      leaseId: item.leaseId,
      billingPeriod,
    }));

    // Post to FinanceStore
    if (addBulkReceivableInvoices) {
      addBulkReceivableInvoices(newInvoices);
    } else {
      newInvoices.forEach(inv => addReceivableInvoice(inv));
    }

    const totalEligibleAmount = eligibleItems.reduce((s, i) => s + Math.round((Number(i.amount) || 0) * 100), 0) / 100;

    const createdList: ReceivableInvoice[] = newInvoices.map((inv, idx) => ({
      ...inv,
      id: `ar-bulk-${Date.now()}-${idx}`,
      status: (inv.amount === 0 ? "Paid" : "Pending") as any,
    }));

    setBatchResult({
      count: eligibleItems.length,
      totalAmount: totalEligibleAmount,
      invoices: createdList,
    });

    toast.success(`Successfully generated ${eligibleItems.length} invoices amounting to QAR ${formatQarAmount(totalEligibleAmount)}!`);

    if (onSuccess) {
      onSuccess(eligibleItems.length, totalEligibleAmount);
    }
  };

  // Print Batch Summary
  const handlePrintBatch = () => {
    window.print();
  };

  // Export Batch CSV
  const handleExportBatchCSV = () => {
    const rows = [
      [`BULK INVOICE BATCH REGISTER - ${branding.companyName || "ZYNO Property Management System"}`],
      [`Billing Entity: ${branding.legalEntityName || "ZYNO Property Management System"} | Cycle: ${billingPeriodLabel} | Generated: ${new Date().toISOString().split("T")[0]}`],
      [],
      ["Invoice Number", "Issue Date", "Due Date", "Period", "Customer / Tenant", "Property", "Unit", "Stream", "GL Account", "Amount (QAR)", "Status"],
      ...selectedItems.map(item => [
        item.invoiceNo,
        issueDate,
        dueDate,
        billingPeriod,
        `"${item.tenant}"`,
        `"${item.property}"`,
        item.unit,
        `"${item.stream}"`,
        item.accountCode,
        item.amount,
        "Pending",
      ]),
    ];

    const csvContent = rows.map(r => r.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `bulk-invoices-${activeTab}-${issueDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("CSV export downloaded successfully.");
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-[min(96vw,72rem)] max-h-[92dvh] overflow-y-auto p-0 rounded-xl border shadow-2xl flex flex-col">
          {/* Header */}
          <DialogHeader className="p-6 border-b bg-gradient-to-r from-primary/10 via-background to-muted/40 shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2 text-xl font-bold">
                  <Sparkles className="h-5 w-5 text-primary" />
                  <span>Bulk Invoice Generation Engine</span>
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Generate periodic accounts receivable invoices in bulk for <strong className="text-foreground">{branding.companyName || "ZYNO Property Management System"}</strong>.
                </DialogDescription>
              </div>

              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-semibold text-xs px-2.5 py-1 bg-background/80 text-primary border-primary/30">
                  <Building2 className="h-3 w-3 mr-1" /> {branding.companyName || "ZYNO Property Management System"}
                </Badge>
                <Badge variant="outline" className="font-mono text-xs px-2.5 py-1 bg-background/80">
                  Cycle: {billingPeriodLabel}
                </Badge>
              </div>
            </div>
          </DialogHeader>

          {/* Mode Selector Tabs */}
          <div className="p-6 pb-2 space-y-4">
            <Tabs value={activeTab} onValueChange={v => setActiveTab(v as any)} className="w-full">
              <TabsList className="grid grid-cols-2 w-full max-w-md h-10 p-1 bg-muted/80">
                <TabsTrigger value="property" className="text-xs font-semibold gap-2">
                  <Building2 className="h-4 w-4" /> Property-Wise Bulk
                </TabsTrigger>
                <TabsTrigger value="customer" className="text-xs font-semibold gap-2">
                  <Users className="h-4 w-4" /> Customer-Wise Bulk
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {/* Global Configuration Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-lg border bg-muted/20 text-xs">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-primary" /> Billing Period / Month
                </Label>
                <Input
                  type="month"
                  className="h-8 text-xs font-medium bg-background"
                  value={billingPeriod}
                  onChange={e => setBillingPeriod(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground">Invoice Issue Date</Label>
                <Input
                  type="date"
                  className="h-8 text-xs bg-background font-mono"
                  value={issueDate}
                  onChange={e => setIssueDate(e.target.value)}
                />
                <p className="text-[10px] text-muted-foreground">
                  Revenue is posted to the ledger on this date; Billing Period is the service month.
                </p>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground">Payment Due Date</Label>
                <Input
                  type="date"
                  className="h-8 text-xs bg-background font-mono"
                  value={dueDate}
                  onChange={e => setDueDate(e.target.value)}
                />
              </div>
            </div>

            {/* ── TAB 1: PROPERTY-WISE ── */}
            {activeTab === "property" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Property Selector */}
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold flex items-center gap-1">
                      <Building className="h-3.5 w-3.5 text-primary" /> Select Property *
                    </Label>
                    <Select value={selectedProperty} onValueChange={setSelectedProperty}>
                      <SelectTrigger className="h-8 text-xs bg-background font-medium">
                        <SelectValue placeholder="Select target property" />
                      </SelectTrigger>
                      <SelectContent>
                        {propertiesList.map(p => (
                          <SelectItem key={p} value={p}>{p}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Revenue Stream */}
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Revenue Stream GL</Label>
                    <Select value={propertyStream} onValueChange={setPropertyStream}>
                      <SelectTrigger className="h-8 text-xs bg-background font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REVENUE_STREAMS.map(s => (
                          <SelectItem key={s.code} value={s.label}>{s.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Pricing Rule */}
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Pricing Calculation</Label>
                    <div className="flex gap-2">
                      <Select value={propertyPricingMode} onValueChange={v => setPropertyPricingMode(v as any)}>
                        <SelectTrigger className="h-8 text-xs bg-background flex-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="lease">Lease Contract Rent</SelectItem>
                          <SelectItem value="fixed">Uniform Fixed Fee</SelectItem>
                        </SelectContent>
                      </Select>
                      {propertyPricingMode === "fixed" && (
                        <Input
                          type="number"
                          className="h-8 w-24 text-xs font-mono bg-background"
                          value={propertyFixedAmount}
                          placeholder="QAR"
                          onChange={e => setPropertyFixedAmount(e.target.value)}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Property Stats Banner */}
                <div className="flex items-center justify-between p-3 rounded-lg border bg-primary/5 text-xs">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1.5 font-medium">
                      <Building2 className="h-4 w-4 text-primary" />
                      <span className="font-bold text-foreground">{selectedProperty}</span>
                    </div>
                    <span className="text-muted-foreground">|</span>
                    <span className="text-muted-foreground">Units in property: <strong className="text-foreground">{propertyBatchItems.length}</strong></span>
                    <span className="text-muted-foreground">Selected for billing: <strong className="text-primary font-bold">{selectedItems.length}</strong></span>
                  </div>

                  <div className="font-mono text-xs">
                    Total Amount: <strong className="text-sm font-bold text-primary">QAR {formatQarAmount(totalAmountSelected)}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* ── TAB 2: CUSTOMER-WISE ── */}
            {activeTab === "customer" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Customer Selector */}
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold flex items-center gap-1">
                      <UserCheck className="h-3.5 w-3.5 text-primary" /> Select Customer / Scope
                    </Label>
                    <Select value={selectedCustomerId} onValueChange={setSelectedCustomerId}>
                      <SelectTrigger className="h-8 text-xs bg-background font-medium">
                        <SelectValue placeholder="All Customers (Batch Mode)" />
                      </SelectTrigger>
                      <SelectContent className="max-h-60">
                        <SelectItem value="">All Customers (Batch Mode - 15)</SelectItem>
                        {customers.map(c => (
                          <SelectItem key={c.id || c.customerId || c.name} value={String(c.id || c.customerId || c.name)}>
                            {c.name} {c.customerId ? `(${c.customerId})` : ""} &bull; {c.type === "company" ? "Corp" : "Ind"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Revenue Stream */}
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Revenue Stream GL</Label>
                    <Select value={customerStream} onValueChange={setCustomerStream}>
                      <SelectTrigger className="h-8 text-xs bg-background font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REVENUE_STREAMS.map(s => (
                          <SelectItem key={s.code} value={s.label}>{s.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Pricing Rule */}
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Pricing Calculation</Label>
                    <div className="flex gap-2">
                      <Select value={customerPricingMode} onValueChange={v => setCustomerPricingMode(v as any)}>
                        <SelectTrigger className="h-8 text-xs bg-background flex-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="lease">Lease Contract Rent</SelectItem>
                          <SelectItem value="fixed">Uniform Fixed Fee</SelectItem>
                        </SelectContent>
                      </Select>
                      {customerPricingMode === "fixed" && (
                        <Input
                          type="number"
                          className="h-8 w-24 text-xs font-mono bg-background"
                          value={customerFixedAmount}
                          placeholder="QAR"
                          onChange={e => setCustomerFixedAmount(e.target.value)}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Customer Scope Banner */}
                <div className="flex items-center justify-between p-3 rounded-lg border bg-primary/5 text-xs">
                  <div className="flex items-center gap-3">
                    <UserCheck className="h-4 w-4 text-primary" />
                    <span className="font-semibold text-foreground">
                      {selectedCustomerId
                        ? `Customer: ${customers.find(c => String(c.id) === selectedCustomerId || c.name === selectedCustomerId || c.customerId === selectedCustomerId)?.name || selectedCustomerId}`
                        : "Scope: Multi-Customer Portfolio Invoicing"}
                    </span>
                    <span className="text-muted-foreground">|</span>
                    <span className="text-muted-foreground">Accounts to bill: <strong className="text-foreground">{customerBatchItems.length}</strong></span>
                    <span className="text-muted-foreground">Selected: <strong className="text-primary font-bold">{selectedItems.length}</strong></span>
                  </div>

                  <div className="font-mono text-xs">
                    Total Amount: <strong className="text-sm font-bold text-primary">QAR {formatQarAmount(totalAmountSelected)}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* Batch Table Controls */}
            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-2 text-xs">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => activeTab === "property" ? toggleSelectAllProperty(true) : toggleSelectAllCustomer(true)}
                  className="h-7 text-xs gap-1"
                >
                  <CheckSquare className="h-3 w-3" /> Select All Eligible ({billableItemsCount})
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => activeTab === "property" ? toggleSelectAllProperty(false) : toggleSelectAllCustomer(false)}
                  className="h-7 text-xs gap-1"
                >
                  <Square className="h-3 w-3" /> Deselect All
                </Button>
              </div>

              <div className="text-xs text-muted-foreground font-medium">
                Units already invoiced for {billingPeriodLabel} are locked to prevent duplicate billing.
              </div>
            </div>

            {/* Invoices Preview Table */}
            <div className="border rounded-lg overflow-hidden max-h-72 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/60 text-xs">
                    <TableHead className="w-10 text-center font-bold">#</TableHead>
                    <TableHead className="w-10 text-center"></TableHead>
                    <TableHead className="font-bold">Unit</TableHead>
                    <TableHead className="font-bold">Tenant / Customer</TableHead>
                    <TableHead className="font-bold">Property</TableHead>
                    <TableHead className="font-bold">Lease / Ref</TableHead>
                    <TableHead className="font-bold">Invoice #</TableHead>
                    <TableHead className="text-right font-bold">Monthly Base Rent (QAR)</TableHead>
                    <TableHead className="text-right font-bold">Billed Amount (QAR)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {currentItems.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-8 text-xs text-muted-foreground">
                        No units or accounts found for this selection.
                      </TableCell>
                    </TableRow>
                  ) : (
                    currentItems.map((item, idx) => (
                      <TableRow
                        key={item.id}
                        className={`text-xs hover:bg-muted/30 transition-colors ${item.alreadyBilled ? "opacity-60 bg-rose-50/30 dark:bg-rose-950/10" : item.selected ? "bg-background" : "opacity-50 bg-muted/10"}`}
                      >
                        <TableCell className="text-center font-mono text-muted-foreground">{idx + 1}</TableCell>
                        <TableCell className="text-center">
                          <Checkbox
                            checked={item.selected && !item.alreadyBilled}
                            disabled={Boolean(item.alreadyBilled)}
                            onCheckedChange={() => activeTab === "property" ? toggleSelectPropertyItem(item.id) : toggleSelectCustomerItem(item.id)}
                          />
                        </TableCell>
                        <TableCell className="font-mono font-bold text-foreground">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{item.unit}</span>
                            {item.alreadyBilled && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-600 border border-rose-500/30 whitespace-nowrap"
                                title={item.concessionNote || `Already invoiced for ${billingPeriodLabel}`}
                              >
                                Already Invoiced {item.existingInvoiceNo ? `(${item.existingInvoiceNo})` : ""}
                              </span>
                            )}
                            {item.isRentFree && !item.alreadyBilled && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/30 whitespace-nowrap"
                                title={item.concessionNote || "Rent-Free Concession Period"}
                              >
                                🎁 Free (QAR 0)
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="font-semibold text-foreground max-w-[180px] truncate" title={item.tenant}>
                          {item.tenant}
                        </TableCell>
                        <TableCell className="text-muted-foreground max-w-[160px] truncate" title={item.property}>
                          {item.property}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-muted-foreground">{item.leaseNumber || "—"}</TableCell>
                        <TableCell className="font-mono text-xs text-primary font-bold">
                          {item.alreadyBilled ? (item.existingInvoiceNo || item.invoiceNo) : item.invoiceNo}
                        </TableCell>
                        <TableCell className="text-right font-mono text-muted-foreground">
                          {formatQarAmount(item.baseRent)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            disabled={Boolean(item.alreadyBilled)}
                            className="h-7 w-28 text-right font-mono font-bold text-xs bg-background inline-block"
                            value={item.amount}
                            onChange={e => {
                              const val = parseFloat(e.target.value) || 0;
                              if (activeTab === "property") {
                                updatePropertyItemAmount(item.id, val);
                              } else {
                                updateCustomerItemAmount(item.id, val);
                              }
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Dialog Footer Actions */}
          <DialogFooter className="p-4 px-4 sm:px-6 border-t bg-muted/40 flex flex-wrap items-center justify-between gap-y-2 sm:justify-between shrink-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Ready to generate:</span>
              <Badge variant="outline" className="font-bold text-primary font-mono text-xs">
                {selectedItems.length} Invoices &bull; QAR {formatQarAmount(totalAmountSelected)}
              </Badge>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleGenerateBulk}
                disabled={selectedItems.length === 0}
                className="gap-2 bg-primary text-primary-foreground font-semibold shadow-md"
              >
                <Sparkles className="h-4 w-4" />
                Generate {selectedItems.length} Invoices
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation & Batch Action Summary Modal */}
      {batchResult && (
        <Dialog open={Boolean(batchResult)} onOpenChange={() => setBatchResult(null)}>
          <DialogContent className="max-w-xl p-6 border shadow-2xl rounded-xl">
            <div className="text-center space-y-3 py-2">
              <div className="h-12 w-12 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Bulk Invoices Generated &amp; Posted!</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Successfully created and registered <strong>{batchResult.count} accounts receivable invoices</strong> totaling{" "}
                <strong className="text-foreground font-mono">QAR {formatQarAmount(batchResult.totalAmount)}</strong> to the tenant sub-ledgers.
              </p>

              <div className="p-3 rounded-lg border bg-muted/30 text-xs font-mono grid grid-cols-2 gap-2 text-left my-4">
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase">Biller / Landlord:</span>
                  <span className="font-bold text-foreground">{branding.companyName || "ZYNO Property Management System"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase">Batch Period:</span>
                  <span className="font-bold text-foreground">{billingPeriodLabel}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase">Posting Status:</span>
                  <span className="text-emerald-600 font-bold">Posted to AR (12413001)</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase">Invoices Count:</span>
                  <span className="font-bold text-foreground">{batchResult.count}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase">Total Billed:</span>
                  <span className="font-bold text-primary font-mono text-sm">QAR {formatQarAmount(batchResult.totalAmount)}</span>
                </div>
              </div>

              {/* Printable Bulk Invoice Batch Register for Print / PDF */}
              <style dangerouslySetInnerHTML={{
                __html: `
                @media print {
                  @page {
                    size: A4 landscape;
                    margin: 8mm;
                  }
                  html, body {
                    overflow: visible !important;
                    height: auto !important;
                    background: #ffffff !important;
                  }
                  body * { visibility: hidden; }
                  #printable-bulk-invoices, #printable-bulk-invoices * { 
                    visibility: visible; 
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                  }
                  #printable-bulk-invoices { 
                    display: block !important;
                    position: absolute; 
                    left: 0; 
                    top: 0; 
                    width: 100%; 
                    padding: 0; 
                    margin: 0;
                    background: #ffffff !important;
                  }
                }
              `}} />
              <div id="printable-bulk-invoices" className="hidden text-left text-foreground bg-white p-6 space-y-4">
                <div className="w-full rounded-lg overflow-hidden border border-border/40 shadow-xs max-h-24 mb-3 bg-white flex items-center justify-center">
                  <img
                    src={bannerUrl}
                    alt={branding.companyName || "ZYNO Property Management System"}
                    className="w-full h-auto max-h-24 object-contain"
                  />
                </div>
                <div className="flex justify-between items-start border-b pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-primary">{branding.companyName || "ZYNO Property Management System"}</h2>
                    <p className="text-xs text-muted-foreground">{branding.legalEntityName || "ZYNO Property Management System"} &bull; Accounts Receivable Department</p>
                    <p className="text-[11px] text-muted-foreground">CR: {branding.crNumber || "-"} &bull; Tel: {branding.phone || "-"}</p>
                  </div>
                  <div className="text-right">
                    <span className="font-black text-xs uppercase px-2.5 py-1 bg-primary/10 text-primary rounded">
                      BULK INVOICE BATCH
                    </span>
                    <p className="text-xs text-muted-foreground mt-1">Period: {billingPeriodLabel}</p>
                    <p className="text-xs text-muted-foreground">Date: {showDate(issueDate)}</p>
                  </div>
                </div>

                <table className="w-full text-xs border">
                  <thead>
                    <tr className="bg-muted text-muted-foreground border-b text-[11px]">
                      <th className="p-2 text-left">Invoice No</th>
                      <th className="p-2 text-left">Tenant / Customer</th>
                      <th className="p-2 text-left">Property &amp; Unit</th>
                      <th className="p-2 text-left">Revenue Stream</th>
                      <th className="p-2 text-right">Amount (QAR)</th>
                      <th className="p-2 text-left">Due Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchResult.invoices.map((inv, idx) => (
                      <tr key={idx} className="border-b">
                        <td className="p-2 font-mono font-bold text-primary">{inv.invoice_no}</td>
                        <td className="p-2 font-medium">{inv.tenant}</td>
                        <td className="p-2 text-muted-foreground">{inv.property} - {inv.unit}</td>
                        <td className="p-2 text-muted-foreground">{inv.stream}</td>
                        <td className="p-2 text-right font-mono font-bold">{formatQarAmount(inv.amount || 0)}</td>
                        <td className="p-2 font-mono text-muted-foreground">{showDate(inv.due_date)}</td>
                      </tr>
                    ))}
                    <tr className="bg-muted/40 font-bold border-t">
                      <td colSpan={4} className="p-2 text-right">Total Invoiced:</td>
                      <td className="p-2 text-right font-mono text-primary text-sm">
                        QAR {formatQarAmount(batchResult.totalAmount)}
                      </td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>

                <div className="flex justify-between items-end pt-4 text-xs border-t">
                  <div>
                    <p className="font-semibold text-muted-foreground">Prepared By: Finance Cashier / Billing Officer</p>
                    <p className="text-[10px] text-muted-foreground">Generated via {branding.companyName || "ZYNO Property Management System"} PMS Billing Engine</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase font-semibold text-muted-foreground">For {branding.companyName || "ZYNO Property Management System"}</p>
                    <div className="h-10 border border-dashed rounded px-4 py-1 text-[10px] font-mono text-muted-foreground flex items-center justify-center mt-1">
                      [AUTHORIZED FINANCE STAMP]
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <Button size="sm" variant="outline" onClick={handleExportBatchCSV} className="gap-1.5 text-xs">
                  <Download className="h-3.5 w-3.5" /> Export Batch CSV
                </Button>
                <Button size="sm" variant="outline" onClick={handlePrintBatch} className="gap-1.5 text-xs">
                  <Printer className="h-3.5 w-3.5" /> Print Invoices
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setBatchResult(null);
                    onOpenChange(false);
                  }}
                  className="bg-primary text-primary-foreground text-xs"
                >
                  Done
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
