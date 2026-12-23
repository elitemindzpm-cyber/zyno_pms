import { showDate } from "@/lib/date-utils";
import React, { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  Building2, Building, TrendingUp, TrendingDown, DollarSign,
  Download, Printer, RefreshCw, Calendar, Filter, Search,
  CheckCircle2, AlertCircle, FileText, ChevronRight, Layers,
  PieChart, ShieldCheck, ArrowUpRight, ArrowDownRight, Eye
} from "lucide-react";
import { toast } from "sonner";
import { useFinanceStore } from "@/lib/finance/finance-store";
import { useAppData } from "@/lib/app-data-context";
import { getDocumentBranding } from "@/lib/document-branding";
import { AL_AMEEN_PAGE1_HEADER_BASE64 } from "@/lib/header-banner-base64";
import { getDayBasedRentFreeDays, calculateContractPeriodMonthlyRevenue, calculatePropertyPortfolioRevenue } from "@/lib/finance/revenue-engine";

interface PropertyPnlMetrics {
  property: string;
  totalUnits: number;
  occupiedUnits: number;
  occupancyRate: number;
  rentalRevenue: number;
  otherRevenue: number;
  totalRevenue: number;
  contractRentMonth: number;
  uninvoicedContractRent: number;
  maintenanceExpense: number;
  payrollExpense: number;
  utilitiesExpense: number;
  cleaningExpense: number;
  rentToLandlordExpense: number;
  otherExpense: number;
  totalExpenses: number;
  netProfit: number;
  profitMargin: number;
  /** Every income / expense ledger with postings for this property in the period. */
  ledgers: PnlLedgerLine[];
  tenancySchedules: Array<{
    unit: string;
    tenant: string;
    contractStart: string;
    contractEnd: string;
    applicableDays: number;
    totalDays: number;
    monthlyRent: number;
    recognizedRevenue: number;
    postedBy: string;
    isInvoiced: boolean;
    reason: string;
  }>;
}

type PnlLedgerLine = { code: string; name: string; section: "Revenue" | "Expenses"; amount: number };

/** Ledger-wise detail: every income and expense ledger that has postings, with section totals and the net result. */
export function PnlLedgerDetail({ ledgers, compact = false }: { ledgers: PnlLedgerLine[]; compact?: boolean }) {
  const income = ledgers.filter((l) => l.section === "Revenue").sort((a, b) => a.code.localeCompare(b.code));
  const expenses = ledgers.filter((l) => l.section === "Expenses").sort((a, b) => a.code.localeCompare(b.code));
  const totalIncome = income.reduce((s, l) => s + l.amount, 0);
  const totalExpenses = expenses.reduce((s, l) => s + l.amount, 0);
  const net = totalIncome - totalExpenses;
  const fmt = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const pad = compact ? "px-2 py-1" : "px-3 py-1.5";
  const block = (title: string, rows: PnlLedgerLine[], total: number, tone: string) => (
    <>
      <tr className={`${tone} font-bold uppercase text-[10px] tracking-wider`}><td colSpan={3} className={pad}>{title}</td></tr>
      {rows.length === 0 ? (
        <tr><td colSpan={3} className={`${pad} italic text-muted-foreground`}>No postings</td></tr>
      ) : rows.map((l) => (
        <tr key={`${title}-${l.code}`} className="border-b border-border/50">
          <td className={`${pad} font-mono text-muted-foreground w-28`}>{l.code}</td>
          <td className={pad}>{l.name}</td>
          <td className={`${pad} text-right font-mono`}>{fmt(l.amount)}</td>
        </tr>
      ))}
      <tr className="font-bold border-b"><td className={pad}></td><td className={pad}>Total {title}</td><td className={`${pad} text-right font-mono`}>{fmt(total)}</td></tr>
    </>
  );
  return (
    <table className="w-full text-xs border rounded">
      <thead>
        <tr className="bg-muted text-muted-foreground text-[11px]">
          <th className={`${pad} text-left`}>Ledger Code</th>
          <th className={`${pad} text-left`}>Ledger Name</th>
          <th className={`${pad} text-right`}>Amount (QAR)</th>
        </tr>
      </thead>
      <tbody>
        {block("Income", income, totalIncome, "bg-emerald-500/10 text-emerald-700")}
        {block("Expenses", expenses, totalExpenses, "bg-rose-500/10 text-rose-700")}
        <tr className={`font-bold ${net >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
          <td className={pad}></td><td className={pad}>Net {net >= 0 ? "Profit" : "Loss"} (Income − Expenses)</td><td className={`${pad} text-right font-mono`}>{fmt(net)}</td>
        </tr>
      </tbody>
    </table>
  );
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

const CORPORATE_HEAD_OFFICE_LABEL = "Corporate Office / Head Office";

function normalizePropertyName(name?: string): string {
  return (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isCorporateOrHeadOfficeProperty(candidate?: string): boolean {
  const raw = (candidate || "").trim().toLowerCase();
  if (!raw) return true;
  return (
    raw.includes("head office") ||
    raw.includes("corporate") ||
    raw === "unassigned" ||
    raw === "general" ||
    raw.startsWith("vehicle no:") ||
    raw.startsWith("cc-veh-")
  );
}

function matchesPropertyName(candidate: string, property: string, knownBuildingKeys?: Set<string>): boolean {
  if (property === CORPORATE_HEAD_OFFICE_LABEL) {
    if (isCorporateOrHeadOfficeProperty(candidate)) return true;
    if (knownBuildingKeys && !knownBuildingKeys.has(normalizePropertyName(candidate))) return true;
    return false;
  }
  return normalizePropertyName(candidate) === normalizePropertyName(property);
}

function formatDateDDMMYYYY(dateStr?: string): string {
  if (!dateStr || dateStr === "—") return dateStr || "—";
  const m = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return dateStr;
}

function usePropertyPnlData(selectedPeriod: string, selectedPropertyFilter: string, searchQuery: string) {
  const { allLedgerTransactions, receivableInvoices, isSyncing, refreshFinanceData } = useFinanceStore();
  const { leases, units } = useAppData();

  // Period Options (Rolling months + Consolidated)
  const periodOptions = useMemo(() => {
    const list: { value: string; label: string }[] = [{ value: "all", label: "All Periods (Consolidated)" }];
    const set = new Set<string>();

    // From transactions
    allLedgerTransactions.forEach(tx => {
      if (tx.date && tx.date.length >= 7) {
        set.add(tx.date.slice(0, 7));
      }
    });

    // Ensure 2026-10 and adjacent months exist
    set.add("2026-10");
    set.add("2026-11");
    set.add("2026-09");
    set.add("2026-08");

    const sorted = Array.from(set).sort((a, b) => b.localeCompare(a));
    sorted.forEach(m => {
      const [y, mon] = m.split("-");
      const mIdx = parseInt(mon, 10) - 1;
      const label = `${MONTH_NAMES[mIdx] || mon} ${y}`;
      list.push({ value: m, label: `${label} (${m})` });
    });
    return list;
  }, [allLedgerTransactions]);

  // Master property list (Always includes "Corporate Office / Head Office" plus all buildings)
  const propertiesList = useMemo(() => {
    const properties = new Map<string, string>();
    units.forEach((unit) => {
      if (unit.property?.trim() && !isCorporateOrHeadOfficeProperty(unit.property)) {
        properties.set(normalizePropertyName(unit.property), unit.property.trim());
      }
    });
    leases.forEach((lease) => {
      if (lease.property?.trim() && !isCorporateOrHeadOfficeProperty(lease.property)) {
        properties.set(normalizePropertyName(lease.property), lease.property.trim());
      }
    });
    allLedgerTransactions.forEach((tx) => {
      const txProp = (tx.property_name || "").trim();
      if (txProp && !isCorporateOrHeadOfficeProperty(txProp)) {
        const key = normalizePropertyName(txProp);
        if (!properties.has(key)) properties.set(key, txProp);
      }
    });
    const sortedBuildings = Array.from(properties.values()).sort((a, b) => a.localeCompare(b));
    return [...sortedBuildings, CORPORATE_HEAD_OFFICE_LABEL];
  }, [units, leases, allLedgerTransactions]);

  const knownBuildingKeys = useMemo(() => {
    const set = new Set<string>();
    propertiesList.forEach(p => {
      if (p !== CORPORATE_HEAD_OFFICE_LABEL) set.add(normalizePropertyName(p));
    });
    return set;
  }, [propertiesList]);

  // ──────────────────────────────────────────────────────────────────────────
  // COMPUTE PROPERTY-WISE P&L (STRICTLY INVOICED / LEDGER-POSTED REVENUE + EXPENSES)
  // Reconciles 100% with Trial Balance & General Ledger
  // ──────────────────────────────────────────────────────────────────────────
  const propertyMetricsList: PropertyPnlMetrics[] = useMemo(() => {
    return propertiesList.map((propName) => {
      const propUnits = units.filter(u => normalizePropertyName(u.property) === normalizePropertyName(propName));
      const propLeases = leases.filter(l => normalizePropertyName(l.property) === normalizePropertyName(propName) && String(l.status) !== "cancelled" && String(l.status) !== "draft");

      let totalUnits = propUnits.length;
      if (totalUnits === 0) totalUnits = propLeases.length;

      const activeTenantsSet = new Set<string>();
      let contractRentMonth = 0;
      // Contract rent of the units that have NO invoice or ledger posting in the period. A unit that is invoiced
      // is never unbilled, even when the ledger line could not be attributed to this property by name.
      let unbilledFromUnits = 0;
      const tenancySchedules: PropertyPnlMetrics["tenancySchedules"] = [];

      // Helper to find matching generated invoice(s) or posted revenue transactions for a lease/unit in the selected period
      const findInvoicedRevenueForUnit = (lease: typeof propLeases[number]) => {
        const unitNorm = (lease.unit || "").trim().toLowerCase();
        const tenantNorm = (lease.tenantName || "").trim().toLowerCase();

        // 1. Check receivableInvoices in FinanceStore
        const matchingArInvoices = receivableInvoices.filter((inv) => {
          const invProp = (inv.property || "").trim();
          if (!matchesPropertyName(invProp, propName)) return false;

          if (selectedPeriod !== "all") {
            const invMonth = inv.billingPeriod || (inv.date ? inv.date.slice(0, 7) : "");
            if (invMonth !== selectedPeriod) return false;
          }

          if (lease.id && inv.leaseId && inv.leaseId === lease.id) return true;
          if (unitNorm && (inv.unit || "").trim().toLowerCase() === unitNorm) return true;
          if (!unitNorm && tenantNorm && (inv.tenant || "").trim().toLowerCase() === tenantNorm) return true;
          return false;
        });

        if (matchingArInvoices.length > 0) {
          const sum = matchingArInvoices.reduce((s, i) => s + (Number(i.amount) || 0), 0);
          const refs = matchingArInvoices.map((i) => i.invoice_no).join(", ");
          return { amount: sum, postedBy: refs, isInvoiced: true };
        }

        // 2. Also check direct Revenue GL postings (e.g., Journal Vouchers / Revenue Batch postings) for this unit
        const matchingTx = allLedgerTransactions.filter((tx) => {
          if (tx.account_type !== "Revenue" || !tx.account_code.startsWith("411")) return false;
          if (tx.source === "Receivable Invoice") return false; // already checked above
          const txProp = (tx.property_name || "").trim();
          if (!matchesPropertyName(txProp, propName)) return false;

          if (selectedPeriod !== "all" && tx.date && !tx.date.startsWith(selectedPeriod)) return false;

          const txUnit = (tx.unit_ref || "").trim().toLowerCase();
          return Boolean(unitNorm && txUnit === unitNorm);
        });

        if (matchingTx.length > 0) {
          const sum = matchingTx.reduce((s, tx) => s + ((tx.credit || 0) - (tx.debit || 0)), 0);
          const refs = Array.from(new Set(matchingTx.map((tx) => tx.reference))).join(", ");
          if (sum > 0) {
            return { amount: sum, postedBy: refs, isInvoiced: true };
          }
        }

        return { amount: 0, postedBy: "Not yet invoiced", isInvoiced: false };
      };

      // 1. Evaluate unit tenancy schedule and check whether each unit is actually invoiced
      propLeases.forEach((l) => {
        const baseMonthlyRent = Number(l.monthlyRent) || 0;
        const invoicedInfo = findInvoicedRevenueForUnit(l);

        if (selectedPeriod === "all") {
          contractRentMonth += baseMonthlyRent;
          if (!invoicedInfo.isInvoiced) unbilledFromUnits += baseMonthlyRent;
          activeTenantsSet.add(l.unit);
          tenancySchedules.push({
            unit: l.unit,
            tenant: l.tenantName,
            contractStart: l.startDate,
            contractEnd: l.endDate,
            applicableDays: 30,
            totalDays: 30,
            monthlyRent: baseMonthlyRent,
            recognizedRevenue: invoicedInfo.amount,
            postedBy: invoicedInfo.postedBy,
            isInvoiced: invoicedInfo.isInvoiced,
            reason: invoicedInfo.isInvoiced ? `Invoiced (${invoicedInfo.postedBy})` : "Not yet invoiced",
          });
        } else {
          // Calculate contract period overlap for selected month (e.g. 2026-10)
          const proration = calculateContractPeriodMonthlyRevenue({
            startDate: l.startDate,
            rentFreeDays: getDayBasedRentFreeDays(l),
            endDate: l.endDate,
            monthlyRent: baseMonthlyRent,
            targetMonth: selectedPeriod,
          });

          if (proration && proration.applicableDays > 0) {
            contractRentMonth += proration.recognizedRevenue;
            if (!invoicedInfo.isInvoiced) unbilledFromUnits += proration.recognizedRevenue;
            activeTenantsSet.add(l.unit);
            tenancySchedules.push({
              unit: l.unit,
              tenant: l.tenantName,
              contractStart: l.startDate,
              contractEnd: l.endDate,
              applicableDays: proration.applicableDays,
              totalDays: proration.totalDaysInMonth,
              monthlyRent: baseMonthlyRent,
              recognizedRevenue: invoicedInfo.amount,
              postedBy: invoicedInfo.postedBy,
              isInvoiced: invoicedInfo.isInvoiced,
              reason: invoicedInfo.isInvoiced ? `Invoiced (${invoicedInfo.postedBy})` : "Not yet invoiced",
            });
          }
        }
      });

      // 2. Compute authoritative Revenue & Expenses strictly from posted General Ledger transactions
      // This guarantees 100% alignment with the Trial Balance and General Ledger!
      let ledgerRentalRev = 0;
      let otherRevenue = 0;
      let maintenanceExpense = 0;
      let payrollExpense = 0;
      let utilitiesExpense = 0;
      let cleaningExpense = 0;
      let rentToLandlordExpense = 0;
      let otherExpense = 0;
      const ledgerMap = new Map<string, PnlLedgerLine>();

      allLedgerTransactions.forEach((tx) => {
        // Match by property name (Corporate Office / Head Office captures Head Office, Vehicle Cost Centers & Unassigned GL entries so TB and Property-Wise P&L reconcile 100%)
        const txProp = (tx.property_name || "").trim();
        if (!matchesPropertyName(txProp, propName, knownBuildingKeys)) return;

        // Date period filtering
        if (selectedPeriod !== "all" && tx.date) {
          if (!tx.date.startsWith(selectedPeriod)) return;
        }

        if (tx.account_type === "Revenue" || tx.account_type === "Expenses") {
          const section = tx.account_type as "Revenue" | "Expenses";
          const amt = section === "Revenue" ? (tx.credit || 0) - (tx.debit || 0) : (tx.debit || 0) - (tx.credit || 0);
          const key = String(tx.account_code || "");
          const cur = ledgerMap.get(key) || { code: key, name: String((tx as any).account_name || key), section, amount: 0 };
          cur.amount += amt;
          ledgerMap.set(key, cur);
        }

        if (tx.account_type === "Revenue") {
          const net = (tx.credit || 0) - (tx.debit || 0);
          if (tx.account_code.startsWith("411")) {
            ledgerRentalRev += net;
          } else {
            otherRevenue += net;
          }
        } else if (tx.account_type === "Expenses") {
          const net = (tx.debit || 0) - (tx.credit || 0);
          if (tx.account_code.startsWith("51004") || tx.account_code.startsWith("502") || tx.account_code.startsWith("521")) {
            maintenanceExpense += net;
          } else if (tx.account_code.startsWith("51101") || tx.account_code.startsWith("501") || tx.account_code.startsWith("523")) {
            payrollExpense += net;
          } else if (tx.account_code.startsWith("51003") || tx.account_code.startsWith("505") || tx.account_code.startsWith("522")) {
            utilitiesExpense += net;
          } else if (tx.account_code === "51004007" || tx.account_code === "51001002" || tx.account_code === "51002002" || tx.account_code.startsWith("503") || tx.account_code === "52100007") {
            cleaningExpense += net;
          } else if (tx.account_code.startsWith("51005")) {
            rentToLandlordExpense += net;
          } else {
            otherExpense += net;
          }
        }
      });

      // ONLY recognize revenue that has actually been invoiced / posted to the ledger (matching Trial Balance)
      const finalRentalRevenue = ledgerRentalRev;
      const totalRevenue = finalRentalRevenue + otherRevenue;
      const uninvoicedContractRent = Math.max(0, Math.min(contractRentMonth - finalRentalRevenue, unbilledFromUnits));
      const totalExpenses = maintenanceExpense + payrollExpense + utilitiesExpense + cleaningExpense + rentToLandlordExpense + otherExpense;
      const netProfit = totalRevenue - totalExpenses;
      const profitMargin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

      const occupiedUnits = Math.max(activeTenantsSet.size, propUnits.filter(u => u.status === "Occupied").length);
      const occupancyRate = totalUnits > 0 ? Math.min(100, Math.round((occupiedUnits / totalUnits) * 100)) : 0;

      return {
        property: propName,
        totalUnits,
        occupiedUnits,
        occupancyRate,
        rentalRevenue: finalRentalRevenue,
        otherRevenue,
        totalRevenue,
        contractRentMonth,
        uninvoicedContractRent,
        maintenanceExpense,
        payrollExpense,
        utilitiesExpense,
        cleaningExpense,
        rentToLandlordExpense,
        otherExpense,
        totalExpenses,
        netProfit,
        profitMargin,
        ledgers: Array.from(ledgerMap.values()).filter((l) => Math.abs(l.amount) >= 0.005),
        tenancySchedules,
      };
    });
  }, [propertiesList, units, leases, receivableInvoices, allLedgerTransactions, selectedPeriod]);

  // Filtered view by property dropdown or search
  const filteredMetricsList = useMemo(() => {
    return propertyMetricsList.filter(m => {
      const isCorpOffice = m.property === CORPORATE_HEAD_OFFICE_LABEL;
      if (
        !isCorpOffice &&
        selectedPropertyFilter !== m.property &&
        m.totalRevenue === 0 &&
        m.totalExpenses === 0 &&
        m.contractRentMonth === 0 &&
        m.uninvoicedContractRent === 0
      ) return false;
      if (selectedPropertyFilter !== "all" && m.property !== selectedPropertyFilter) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return m.property.toLowerCase().includes(q);
      }
      return true;
    });
  }, [propertyMetricsList, selectedPropertyFilter, searchQuery]);

  // Portfolio Totals
  const portfolioSummary = useMemo(() => {
    const totalRev = filteredMetricsList.reduce((acc, m) => acc + m.totalRevenue, 0);
    const totalRental = filteredMetricsList.reduce((acc, m) => acc + m.rentalRevenue, 0);
    const totalOther = filteredMetricsList.reduce((acc, m) => acc + m.otherRevenue, 0);
    const totalExp = filteredMetricsList.reduce((acc, m) => acc + m.totalExpenses, 0);
    const totalContractRent = filteredMetricsList.reduce((acc, m) => acc + m.contractRentMonth, 0);
    const totalUninvoicedRent = filteredMetricsList.reduce((acc, m) => acc + m.uninvoicedContractRent, 0);
    const totalNet = totalRev - totalExp;
    const avgMargin = totalRev > 0 ? (totalNet / totalRev) * 100 : 0;

    // Top performer
    const sorted = [...filteredMetricsList].sort((a, b) => b.netProfit - a.netProfit);
    const topProperty = sorted[0]?.property || "—";
    const topProfit = sorted[0]?.netProfit || 0;

    return {
      totalRevenue: totalRev,
      totalRental,
      totalOther,
      totalExpenses: totalExp,
      totalContractRent,
      totalUninvoicedRent,
      netProfit: totalNet,
      margin: avgMargin,
      topProperty,
      topProfit,
      propertyCount: filteredMetricsList.length,
    };
  }, [filteredMetricsList]);

  return {
    isSyncing,
    refreshFinanceData,
    periodOptions,
    propertiesList,
    propertyMetricsList,
    filteredMetricsList,
    portfolioSummary,
  };
}

export function PropertyWiseProfitAndLossSubModule() {
  const branding = useMemo(() => getDocumentBranding(), []);
  const bannerUrl = branding.headerImageUrl || AL_AMEEN_PAGE1_HEADER_BASE64;

  const [selectedPeriod, setSelectedPeriod] = useState<string>("2026-10");
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState<string>("all");
  const [activeDrillDownProperty, setActiveDrillDownProperty] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");

  const {
    isSyncing,
    refreshFinanceData,
    periodOptions,
    propertiesList,
    propertyMetricsList,
    filteredMetricsList,
    portfolioSummary,
  } = usePropertyPnlData(selectedPeriod, selectedPropertyFilter, searchQuery);

  // Selected drill-down property
  const activePropertyData = useMemo(() => {
    if (!activeDrillDownProperty) return null;
    return propertyMetricsList.find(m => m.property === activeDrillDownProperty) || null;
  }, [activeDrillDownProperty, propertyMetricsList]);

  // Print P&L
  const handlePrint = () => {
    window.print();
  };

  // Export CSV
  const handleExportCSV = () => {
    const rows = [
      [`PROPERTY-WISE PROFIT & LOSS STATEMENT - ${branding.companyName || "ZYNO Property Management System"}`],
      [`Period: ${selectedPeriod === "all" ? "All Periods (Consolidated)" : selectedPeriod} | Generated: ${new Date().toISOString().split("T")[0]}`],
      [],
      [
        "Property Name",
        "Total Units",
        "Occupied",
        "Occupancy %",
        "Rental Revenue (Accrual)",
        "Other Revenue",
        "Total Revenue (QAR)",
        "Maintenance & Repairs",
        "Staff & Payroll",
        "Utilities (Kahramaa)",
        "Cleaning & Sanitation",
        "Other Operating Expenses",
        "Total Operating Expenses (QAR)",
        "Net Profit / (Loss) (QAR)",
        "Net Operating Margin %"
      ],
      ...filteredMetricsList.map(m => [
        `"${m.property}"`,
        m.totalUnits,
        m.occupiedUnits,
        `${m.occupancyRate}%`,
        m.rentalRevenue,
        m.otherRevenue,
        m.totalRevenue,
        m.maintenanceExpense,
        m.payrollExpense,
        m.utilitiesExpense,
        m.cleaningExpense,
        m.otherExpense,
        m.totalExpenses,
        m.netProfit,
        `${m.profitMargin.toFixed(1)}%`
      ]),
      [],
      [
        "PORTFOLIO TOTAL",
        "",
        "",
        "",
        portfolioSummary.totalRental,
        portfolioSummary.totalOther,
        portfolioSummary.totalRevenue,
        "",
        "",
        "",
        "",
        "",
        portfolioSummary.totalExpenses,
        portfolioSummary.netProfit,
        `${portfolioSummary.margin.toFixed(1)}%`
      ]
    ];

    // Ledger-wise detail per property
    rows.push([], ["DETAILED LEDGER-WISE P&L"]);
    filteredMetricsList.filter(m => m.ledgers.length > 0).forEach(m => {
      rows.push([], [`"${m.property}"`], ["Section", "Ledger Code", "Ledger Name", "Amount (QAR)"]);
      [...m.ledgers].sort((a, b) => (a.section === b.section ? a.code.localeCompare(b.code) : a.section === "Revenue" ? -1 : 1))
        .forEach(l => rows.push([l.section === "Revenue" ? "Income" : "Expense", l.code, `"${l.name.replace(/"/g, '""')}"`, l.amount.toFixed(2)]));
      rows.push(["", "", "Net Profit / (Loss)", m.netProfit.toFixed(2)]);
    });

    const csvContent = rows.map(r => r.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `property-pnl-${selectedPeriod}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Property-wise P&L exported to CSV successfully.");
  };

  return (
    <div className="space-y-4">
      {/* ── TOP HEADER & CONTROLS ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" />
            <h3 className="text-base font-bold text-foreground">Property-Wise Profit &amp; Loss Report (P&amp;L)</h3>
            <Badge variant="outline" className="text-[10px] font-mono bg-emerald-500/10 text-emerald-700 border-emerald-300">
              Accrual Contract Basis
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Property performance recognizing revenue on lease contract tenancy periods, matched against site operating expenses.
          </p>
        </div>

        {/* Global Action Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="h-8 text-xs w-[190px] font-medium bg-background">
              <Calendar className="h-3.5 w-3.5 mr-1.5 text-primary" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {periodOptions.map(p => (
                <SelectItem key={p.value} value={p.value} className="text-xs font-medium">
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            size="sm"
            variant="outline"
            onClick={refreshFinanceData}
            disabled={isSyncing}
            className="h-8 text-xs gap-1.5"
            title="Refresh Ledger Transactions"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            Refresh
          </Button>

          <Button size="sm" variant="outline" onClick={handleExportCSV} className="h-8 text-xs gap-1.5">
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>

          <Button size="sm" variant="outline" onClick={handlePrint} className="h-8 text-xs gap-1.5">
            <Printer className="h-3.5 w-3.5" /> Print Report
          </Button>
        </div>
      </div>

      {/* Accrual Standard Callout Banner */}
      <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-emerald-950 dark:text-emerald-100">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>
            <strong>Revenue Recognition Standard (Trial Balance Aligned):</strong> Only <strong>invoiced / ledger-posted revenue</strong> is recognized as Rental Revenue in this P&amp;L report, ensuring 100% reconciliation with the Trial Balance and General Ledger. Unbilled contract rent is tracked separately and excluded from recognized revenue until invoiced.
          </span>
        </div>
        <div className="text-right shrink-0">
          <span className="text-[10px] uppercase font-mono text-emerald-800 font-semibold block">Accounting Month</span>
          <span className="font-bold text-xs text-foreground font-mono">{selectedPeriod === "all" ? "Consolidated" : selectedPeriod}</span>
        </div>
      </div>

      {portfolioSummary.totalUninvoicedRent > 0 && (
        <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs flex items-center justify-between gap-3 text-amber-950 dark:text-amber-100">
          <span>
            <strong>Unbilled Contract Rent Notice:</strong> QR {portfolioSummary.totalUninvoicedRent.toLocaleString()} of active contract rent for {selectedPeriod === "all" ? "the portfolio" : selectedPeriod} has <strong>not yet been invoiced</strong> and is <strong>not included</strong> in recognized revenue above. Run <strong>Bulk Invoice (Property-Wise)</strong> or check the <strong>Unbilled Units Report</strong> to generate invoices for those properties.
          </span>
        </div>
      )}

      {/* ── KPI METRICS CARDS ── */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <Card className="p-3.5 shadow-xs border bg-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Portfolio Revenue</span>
            <div className="p-1.5 rounded-md bg-emerald-500/10 text-emerald-600">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-xl font-bold font-mono text-emerald-600">
              QR {portfolioSummary.totalRevenue.toLocaleString()}
            </span>
            <span className="text-[10px] text-muted-foreground font-mono">
              Rental: QR {portfolioSummary.totalRental.toLocaleString()}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">
            Contract-period accrual across {portfolioSummary.propertyCount} properties
          </p>
        </Card>

        <Card className="p-3.5 shadow-xs border bg-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Operating Expenses</span>
            <div className="p-1.5 rounded-md bg-rose-500/10 text-rose-600">
              <TrendingDown className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-xl font-bold font-mono text-rose-600">
              -QR {portfolioSummary.totalExpenses.toLocaleString()}
            </span>
            <span className="text-[10px] text-muted-foreground">Direct Site Costs</span>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">
            Maintenance, Kahramaa, staff &amp; facility services
          </p>
        </Card>

        <Card className={`p-3.5 shadow-xs border ${portfolioSummary.netProfit >= 0 ? "bg-emerald-500/5 border-emerald-500/20" : "bg-rose-500/5 border-rose-500/20"}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Net Operating Profit</span>
            <div className={`p-1.5 rounded-md ${portfolioSummary.netProfit >= 0 ? "bg-emerald-500/20 text-emerald-700" : "bg-rose-500/20 text-rose-700"}`}>
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className={`text-xl font-bold font-mono ${portfolioSummary.netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
              QR {Math.abs(portfolioSummary.netProfit).toLocaleString()}
            </span>
            <Badge variant="outline" className={`font-mono text-xs ${portfolioSummary.margin >= 0 ? "text-emerald-700 border-emerald-300" : "text-rose-700 border-rose-300"}`}>
              {portfolioSummary.margin >= 0 ? "+" : ""}{portfolioSummary.margin.toFixed(1)}% Margin
            </Badge>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">
            Net Operating Income (NOI) across active portfolio
          </p>
        </Card>

        <Card className="p-3.5 shadow-xs border bg-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Top Performing Property</span>
            <div className="p-1.5 rounded-md bg-blue-500/10 text-blue-600">
              <Building className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 truncate font-bold text-sm text-foreground" title={portfolioSummary.topProperty}>
            {portfolioSummary.topProperty}
          </div>
          <div className="flex items-center justify-between text-xs mt-1">
            <span className="text-muted-foreground text-[11px]">Net Profit:</span>
            <span className="font-mono font-bold text-emerald-600">QR {portfolioSummary.topProfit.toLocaleString()}</span>
          </div>
        </Card>
      </div>

      {/* ── FILTER & SEARCH BAR ── */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 rounded-lg border bg-muted/20 text-xs">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="w-full sm:w-64">
            <Select value={selectedPropertyFilter} onValueChange={setSelectedPropertyFilter}>
              <SelectTrigger className="h-8 text-xs bg-background">
                <Building2 className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue placeholder="All Properties" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Properties (Comparison View)</SelectItem>
                {propertiesList.map(p => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <Input
              placeholder="Search property..."
              className="h-8 pl-8 text-xs bg-background"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="text-xs text-muted-foreground">
          Showing <strong>{filteredMetricsList.length}</strong> of {propertiesList.length} properties
        </div>
      </div>

      {/* ── COMPARATIVE PROPERTY P&L TABLE ── */}
      <Card className="shadow-xs border overflow-hidden">
        <div className="p-4 border-b bg-muted/40 flex items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <span>Multi-Property Financial Performance Comparison</span>
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Property-wise breakdown of recognized rental revenue, recovery income, and operating expenses.
            </CardDescription>
          </div>
          <Badge variant="outline" className="text-xs font-mono">
            Cycle: {selectedPeriod === "all" ? "All" : selectedPeriod}
          </Badge>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/60 text-xs">
                <TableHead className="font-bold">Property Name</TableHead>
                <TableHead className="text-center font-bold">Occupancy</TableHead>
                <TableHead className="text-right font-bold text-emerald-700">Rental Revenue</TableHead>
                <TableHead className="text-right font-bold">Other Income</TableHead>
                <TableHead className="text-right font-bold text-primary">Total Revenue</TableHead>
                <TableHead className="text-right font-bold">Maintenance</TableHead>
                <TableHead className="text-right font-bold">Utilities</TableHead>
                <TableHead className="text-right font-bold">Staff &amp; Other</TableHead>
                <TableHead className="text-right font-bold text-rose-600">Total Expenses</TableHead>
                <TableHead className="text-right font-bold">Net Profit / (Loss)</TableHead>
                <TableHead className="text-center font-bold">Margin</TableHead>
                <TableHead className="text-right font-bold text-muted-foreground">Contract Rent (Month)</TableHead>
                <TableHead className="text-right font-bold text-amber-700">Unbilled Rent</TableHead>
                <TableHead className="text-center font-bold w-16">Drill-Down</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredMetricsList.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={14} className="text-center py-8 text-xs text-muted-foreground">
                    No properties match the selected criteria.
                  </TableCell>
                </TableRow>
              ) : (
                filteredMetricsList.map((m) => {
                  const isProfitable = m.netProfit >= 0;
                  return (
                    <TableRow key={m.property} className="text-xs hover:bg-muted/30 transition-colors">
                      <TableCell className="font-bold text-foreground max-w-[200px] truncate" title={m.property}>
                        <div className="flex items-center gap-1.5">
                          <Building className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span>{m.property}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {m.occupiedUnits}/{m.totalUnits} ({m.occupancyRate}%)
                        </Badge>
                      </TableCell>
                      <TableCell className={`text-right font-mono font-medium ${m.rentalRevenue > 0 ? "text-emerald-600" : "text-muted-foreground"}`}>
                        QR {m.rentalRevenue.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">
                        {m.otherRevenue > 0 ? m.otherRevenue.toLocaleString() : "—"}
                      </TableCell>
                      <TableCell className={`text-right font-mono font-bold ${m.totalRevenue > 0 ? "text-foreground" : "text-muted-foreground"}`}>
                        QR {m.totalRevenue.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">
                        {m.maintenanceExpense > 0 ? m.maintenanceExpense.toLocaleString() : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">
                        {m.utilitiesExpense > 0 ? m.utilitiesExpense.toLocaleString() : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">
                        {(m.payrollExpense + m.cleaningExpense + m.otherExpense) > 0 ? (m.payrollExpense + m.cleaningExpense + m.otherExpense).toLocaleString() : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-rose-600">
                        {m.totalExpenses > 0 ? `-${m.totalExpenses.toLocaleString()}` : "0"}
                      </TableCell>
                      <TableCell className={`text-right font-mono font-bold ${m.netProfit > 0 ? "text-emerald-600" : m.netProfit < 0 ? "text-rose-600" : "text-muted-foreground"}`}>
                        QR {Math.abs(m.netProfit).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant="outline" className={`text-[10px] font-mono ${isProfitable ? "bg-emerald-50 text-emerald-700 border-emerald-300" : "bg-rose-50 text-rose-700 border-rose-300"}`}>
                          {isProfitable ? "+" : ""}{m.profitMargin.toFixed(1)}%
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">
                        QR {m.contractRentMonth.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right font-mono text-amber-600 font-medium">
                        {m.uninvoicedContractRent > 0 ? `QR ${m.uninvoicedContractRent.toLocaleString()}` : "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setActiveDrillDownProperty(m.property)}
                          className="h-7 w-7 p-0"
                          title="View Property P&L Details"
                        >
                          <Eye className="h-3.5 w-3.5 text-primary" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Portfolio Table Footer Summary */}
        <div className="p-3 px-4 sm:px-6 bg-muted/40 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="font-semibold text-foreground flex items-center gap-2">
            <span>Portfolio Total:</span>
            <Badge variant="outline" className="font-mono text-xs">
              {portfolioSummary.propertyCount} Properties
            </Badge>
          </div>
          <div className="flex items-center gap-6 font-mono text-xs">
            <div>
              <span className="text-muted-foreground mr-1">Revenue:</span>
              <strong className="text-emerald-600">QR {portfolioSummary.totalRevenue.toLocaleString()}</strong>
            </div>
            <div>
              <span className="text-muted-foreground mr-1">Expenses:</span>
              <strong className="text-rose-600">-QR {portfolioSummary.totalExpenses.toLocaleString()}</strong>
            </div>
            <div>
              <span className="text-muted-foreground mr-1">Net Operating Profit:</span>
              <strong className={portfolioSummary.netProfit >= 0 ? "text-emerald-600" : "text-rose-600"}>
                QR {portfolioSummary.netProfit.toLocaleString()}
              </strong>
            </div>
          </div>
        </div>
      </Card>

      {/* ── PROPERTY DRILL-DOWN MODAL / PANEL ── */}
      {activePropertyData && (
        <Dialog open={Boolean(activePropertyData)} onOpenChange={() => setActiveDrillDownProperty(null)}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-0 rounded-xl">
            <DialogHeader className="p-6 border-b bg-gradient-to-r from-primary/10 via-background to-muted/40">
              <div className="flex items-center justify-between">
                <div>
                  <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                    <Building className="h-5 w-5 text-primary" />
                    <span>{activePropertyData.property} — Property P&amp;L Statement</span>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Period: <strong>{selectedPeriod === "all" ? "Consolidated" : selectedPeriod}</strong> &bull; Accrual contract tenancy schedules and operating expenses.
                  </DialogDescription>
                </div>
                <Badge variant="outline" className={`font-mono font-bold text-xs ${activePropertyData.netProfit >= 0 ? "text-emerald-700 border-emerald-300 bg-emerald-50" : "text-rose-700 border-rose-300 bg-rose-50"}`}>
                  Net Profit: QR {activePropertyData.netProfit.toLocaleString()} ({activePropertyData.profitMargin.toFixed(1)}%)
                </Badge>
              </div>
            </DialogHeader>

            <div className="p-6 space-y-4 text-xs">
              {/* Financial Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg border bg-muted/20">
                  <span className="text-muted-foreground block text-[10px] uppercase">Occupancy</span>
                  <span className="text-base font-bold text-foreground font-mono">
                    {activePropertyData.occupiedUnits} / {activePropertyData.totalUnits} ({activePropertyData.occupancyRate}%)
                  </span>
                </div>
                <div className="p-3 rounded-lg border bg-emerald-500/10 border-emerald-500/20">
                  <span className="text-emerald-800 dark:text-emerald-300 block text-[10px] uppercase font-bold">Total Revenue</span>
                  <span className="text-base font-bold text-emerald-600 font-mono">
                    QR {activePropertyData.totalRevenue.toLocaleString()}
                  </span>
                </div>
                <div className="p-3 rounded-lg border bg-rose-500/10 border-rose-500/20">
                  <span className="text-rose-800 dark:text-rose-300 block text-[10px] uppercase font-bold">Operating Expenses</span>
                  <span className="text-base font-bold text-rose-600 font-mono">
                    -QR {activePropertyData.totalExpenses.toLocaleString()}
                  </span>
                </div>
                <div className={`p-3 rounded-lg border ${activePropertyData.netProfit >= 0 ? "bg-emerald-500/10 border-emerald-500/30" : "bg-rose-500/10 border-rose-500/30"}`}>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">Net Profit (NOI)</span>
                  <span className={`text-base font-bold font-mono ${activePropertyData.netProfit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    QR {activePropertyData.netProfit.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Ledger-wise detail */}
              <div className="p-4 rounded-lg border bg-muted/20 space-y-2">
                <h4 className="font-bold text-xs text-foreground">Detailed Property P&amp;L — Ledger-wise</h4>
                <PnlLedgerDetail ledgers={activePropertyData.ledgers} />
              </div>

              {/* Tenancy Schedule Details */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs flex items-center gap-1.5 text-foreground">
                    <FileText className="h-4 w-4 text-primary" />
                    <span>Unit Tenancy Schedule &amp; Invoicing Status ({activePropertyData.tenancySchedules.length} Active Leases)</span>
                  </h4>
                  <span className="text-[11px] text-muted-foreground font-mono">
                    Only invoiced units are recognized in P&amp;L ({selectedPeriod})
                  </span>
                </div>

                <div className="border rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60 text-[11px]">
                        <TableHead className="font-bold">Unit</TableHead>
                        <TableHead className="font-bold">Tenant</TableHead>
                        <TableHead className="font-bold">Contract Term</TableHead>
                        <TableHead className="text-center font-bold">Days in Month</TableHead>
                        <TableHead className="text-right font-bold">Monthly Rent</TableHead>
                        <TableHead className="text-right font-bold text-emerald-600">Recognized (QAR)</TableHead>
                        <TableHead className="font-bold">Posted By</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activePropertyData.tenancySchedules.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center py-6 text-xs text-muted-foreground">
                            No active tenancy schedules found for this property in this period.
                          </TableCell>
                        </TableRow>
                      ) : (
                        activePropertyData.tenancySchedules.map((ts, idx) => (
                          <TableRow key={idx} className="text-xs hover:bg-muted/30">
                            <TableCell className="font-mono font-bold">{ts.unit}</TableCell>
                            <TableCell className="font-medium text-foreground">{ts.tenant}</TableCell>
                            <TableCell className="font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                              {formatDateDDMMYYYY(ts.contractStart)} → {formatDateDDMMYYYY(ts.contractEnd)}
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge variant="outline" className="text-[10px] font-mono">
                                {ts.applicableDays} of {ts.totalDays} days
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right font-mono text-muted-foreground">
                              QR {ts.monthlyRent.toLocaleString()}
                            </TableCell>
                            <TableCell className={`text-right font-mono font-bold ${ts.isInvoiced ? "text-emerald-600" : "text-muted-foreground"}`}>
                              QR {ts.recognizedRevenue.toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-[11px]">
                              {ts.isInvoiced ? (
                                <Badge variant="outline" className="text-[10px] font-mono bg-emerald-50 text-emerald-700 border-emerald-300">
                                  {ts.postedBy}
                                </Badge>
                              ) : (
                                <span className="italic text-amber-600 font-medium">{ts.postedBy}</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>

              {/* Expense Breakdown Card */}
              <div className="p-4 rounded-lg border bg-muted/20 space-y-2">
                <h4 className="font-bold text-xs text-foreground">Operating Expenses Breakdown</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-muted-foreground">Maintenance (51004):</span>
                    <span className="font-mono font-medium">QR {activePropertyData.maintenanceExpense.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-muted-foreground">Utilities Kahramaa (51003):</span>
                    <span className="font-mono font-medium">QR {activePropertyData.utilitiesExpense.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-muted-foreground">Staff &amp; Payroll (51101):</span>
                    <span className="font-mono font-medium">QR {activePropertyData.payrollExpense.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-muted-foreground">Cleaning &amp; AMC:</span>
                    <span className="font-mono font-medium">QR {activePropertyData.cleaningExpense.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-muted-foreground">Rent to Landlord (51005):</span>
                    <span className="font-mono font-medium">QR {activePropertyData.rentToLandlordExpense.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-muted-foreground">Other Operating (Bank Charges, etc.):</span>
                    <span className="font-mono font-medium">QR {activePropertyData.otherExpense.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter className="p-4 border-t bg-muted/40">
              <Button variant="outline" size="sm" onClick={() => setActiveDrillDownProperty(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ── PRINTABLE TEMPLATE (A4 Landscape) ── */}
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
          #printable-property-pnl, #printable-property-pnl * { 
            visibility: visible; 
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #printable-property-pnl { 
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
      <div id="printable-property-pnl" className="hidden text-left text-foreground bg-white p-6 space-y-4">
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
            <p className="text-xs text-muted-foreground">{branding.legalEntityName || "ZYNO Property Management System"} &bull; Finance &amp; Asset Management</p>
            <p className="text-[11px] text-muted-foreground">Property-Wise Profit and Loss Statement (Accrual Basis)</p>
          </div>
          <div className="text-right">
            <span className="font-black text-xs uppercase px-2.5 py-1 bg-primary/10 text-primary rounded">
              P&amp;L REPORT
            </span>
            <p className="text-xs text-muted-foreground mt-1">Period: {selectedPeriod === "all" ? "Consolidated" : selectedPeriod}</p>
            <p className="text-xs text-muted-foreground">Date: {showDate(new Date())}</p>
          </div>
        </div>

        <table className="w-full text-xs border">
          <thead>
            <tr className="bg-muted text-muted-foreground border-b text-[11px]">
              <th className="p-2 text-left">Property Name</th>
              <th className="p-2 text-center">Occupancy</th>
              <th className="p-2 text-right">Rental Revenue</th>
              <th className="p-2 text-right">Other Revenue</th>
              <th className="p-2 text-right">Total Revenue (QAR)</th>
              <th className="p-2 text-right">Maintenance</th>
              <th className="p-2 text-right">Utilities</th>
              <th className="p-2 text-right">Staff &amp; Other</th>
              <th className="p-2 text-right">Total Expenses (QAR)</th>
              <th className="p-2 text-right">Net Profit (QAR)</th>
              <th className="p-2 text-center">Margin</th>
            </tr>
          </thead>
          <tbody>
            {filteredMetricsList.map((m, idx) => (
              <tr key={idx} className="border-b">
                <td className="p-2 font-bold">{m.property}</td>
                <td className="p-2 text-center">{m.occupancyRate}%</td>
                <td className="p-2 text-right font-mono">{m.rentalRevenue.toLocaleString()}</td>
                <td className="p-2 text-right font-mono">{m.otherRevenue.toLocaleString()}</td>
                <td className="p-2 text-right font-mono font-bold">{m.totalRevenue.toLocaleString()}</td>
                <td className="p-2 text-right font-mono">{m.maintenanceExpense.toLocaleString()}</td>
                <td className="p-2 text-right font-mono">{m.utilitiesExpense.toLocaleString()}</td>
                <td className="p-2 text-right font-mono">{(m.payrollExpense + m.cleaningExpense + m.rentToLandlordExpense + m.otherExpense).toLocaleString()}</td>
                <td className="p-2 text-right font-mono font-bold text-rose-600">-{m.totalExpenses.toLocaleString()}</td>
                <td className="p-2 text-right font-mono font-bold text-emerald-600">{m.netProfit.toLocaleString()}</td>
                <td className="p-2 text-center font-mono">{m.profitMargin.toFixed(1)}%</td>
              </tr>
            ))}
            <tr className="bg-muted/40 font-bold border-t">
              <td className="p-2">PORTFOLIO TOTAL:</td>
              <td className="p-2 text-center"></td>
              <td className="p-2 text-right font-mono">{portfolioSummary.totalRental.toLocaleString()}</td>
              <td className="p-2 text-right font-mono">{portfolioSummary.totalOther.toLocaleString()}</td>
              <td className="p-2 text-right font-mono text-primary">{portfolioSummary.totalRevenue.toLocaleString()}</td>
              <td colSpan={3} className="p-2"></td>
              <td className="p-2 text-right font-mono text-rose-600">-{portfolioSummary.totalExpenses.toLocaleString()}</td>
              <td className="p-2 text-right font-mono text-emerald-600">{portfolioSummary.netProfit.toLocaleString()}</td>
              <td className="p-2 text-center font-mono">{portfolioSummary.margin.toFixed(1)}%</td>
            </tr>
          </tbody>
        </table>

        <div className="space-y-3 pt-4">
          <h3 className="text-sm font-bold">Detailed Property P&amp;L — Ledger-wise</h3>
          {filteredMetricsList.filter((m) => m.ledgers.length > 0).map((m) => (
            <div key={`print-detail-${m.property}`} className="space-y-1" style={{ breakInside: "avoid" }}>
              <div className="text-xs font-bold">{m.property}</div>
              <PnlLedgerDetail ledgers={m.ledgers} compact />
            </div>
          ))}
        </div>

        <div className="flex justify-between items-end pt-6 text-xs border-t">
          <div>
            <p className="font-semibold text-muted-foreground">Certified By: Chief Financial Officer / Head of Finance</p>
            <p className="text-[10px] text-muted-foreground">Compliant with Qatar Real Estate Tenancy Accrual Accounting Standards</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase font-semibold text-muted-foreground">Authorized Corporate Seal</p>
            <div className="h-10 border border-dashed rounded px-4 py-1 text-[10px] font-mono text-muted-foreground flex items-center justify-center mt-1">
              [{(branding.companyName || "COMPANY").toUpperCase()} FINANCE SEAL]
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PropertyWiseDetailedPnlSubModule() {
  const branding = useMemo(() => getDocumentBranding(), []);
  const bannerUrl = branding.headerImageUrl || AL_AMEEN_PAGE1_HEADER_BASE64;

  const [selectedPeriod, setSelectedPeriod] = useState<string>("2026-10");
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const {
    isSyncing,
    refreshFinanceData,
    periodOptions,
    propertiesList,
    filteredMetricsList,
    portfolioSummary,
  } = usePropertyPnlData(selectedPeriod, selectedPropertyFilter, searchQuery);

  const detailedList = useMemo(
    () => filteredMetricsList.filter((m) => m.ledgers.length > 0 || selectedPropertyFilter === m.property),
    [filteredMetricsList, selectedPropertyFilter],
  );

  const selectedPeriodLabel = useMemo(
    () => periodOptions.find((p) => p.value === selectedPeriod)?.label || selectedPeriod,
    [periodOptions, selectedPeriod],
  );

  const fmtAmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const exportDetailedCSV = () => {
    const rows: Array<Array<string>> = [
      ["Property-Wise Profit and Loss Statement (Detailed, Ledger-wise)", selectedPeriodLabel],
      [`Company: ${branding.companyName || "ZYNO Property Management System"}`, `Generated: ${new Date().toISOString().slice(0, 10)}`],
      [],
    ];

    for (const m of detailedList) {
      const incomeLedgers = m.ledgers.filter((l) => l.section === "Revenue").sort((a, b) => a.code.localeCompare(b.code));
      const expenseLedgers = m.ledgers.filter((l) => l.section === "Expenses").sort((a, b) => a.code.localeCompare(b.code));
      rows.push([`PROPERTY: ${m.property}`]);
      rows.push(["Ledger Code", "Ledger Name", "Section", "Amount (QAR)"]);
      for (const l of incomeLedgers) rows.push([l.code, l.name, "Income", l.amount.toFixed(2)]);
      rows.push(["", "Total Operating Revenue (A)", "Income", m.totalRevenue.toFixed(2)]);
      for (const l of expenseLedgers) rows.push([l.code, l.name, "Expenses", l.amount.toFixed(2)]);
      rows.push(["", "Total Operating Expenses (B)", "Expenses", m.totalExpenses.toFixed(2)]);
      rows.push(["", m.netProfit >= 0 ? "Net Operating Profit (A - B)" : "Net Operating Loss (A - B)", "Net Result", m.netProfit.toFixed(2)]);
      rows.push([]);
    }

    rows.push(
      ["PORTFOLIO GRAND TOTAL", `Properties: ${detailedList.length}`, "", ""],
      ["", "Total Operating Revenue (A)", "Income", portfolioSummary.totalRevenue.toFixed(2)],
      ["", "Total Operating Expenses (B)", "Expenses", portfolioSummary.totalExpenses.toFixed(2)],
      ["", portfolioSummary.netProfit >= 0 ? "Net Operating Profit (A - B)" : "Net Operating Loss (A - B)", "Net Result", portfolioSummary.netProfit.toFixed(2)],
    );

    const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Property_Wise_PnL_Detailed_${selectedPeriod}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Property-Wise Detailed P&L exported to Excel/CSV");
  };

  const renderPropertyStatement = (m: PropertyPnlMetrics, compact = false) => {
    const incomeLedgers = m.ledgers.filter((l) => l.section === "Revenue").sort((a, b) => a.code.localeCompare(b.code));
    const expenseLedgers = m.ledgers.filter((l) => l.section === "Expenses").sort((a, b) => a.code.localeCompare(b.code));
    const isProfit = m.netProfit >= 0;

    return (
      <Card key={m.property} className="p-0 overflow-hidden text-xs shadow-sm bg-card border" style={{ breakInside: "avoid" }}>
        <div className="bg-muted/60 px-5 py-3 border-b flex flex-wrap justify-between items-center gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary shrink-0" />
            <span className="font-bold text-sm text-foreground">{m.property}</span>
            {m.totalUnits > 0 && (
              <Badge variant="outline" className="text-[10px] font-mono">
                {m.occupiedUnits}/{m.totalUnits} Units ({m.occupancyRate}%)
              </Badge>
            )}
          </div>
          <Badge
            variant="outline"
            className={`font-mono text-xs ${isProfit ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30" : "bg-rose-500/10 text-rose-700 border-rose-500/30"}`}
          >
            {isProfit ? "Net Profit" : "Net Loss"}: {m.netProfit < 0 ? "-" : ""}QAR {fmtAmt(Math.abs(m.netProfit))}
          </Badge>
        </div>

        <div className="bg-muted/30 px-5 py-2 border-b flex justify-between items-center">
          <span className="font-bold uppercase tracking-wider text-[11px] text-muted-foreground">Particulars / Ledger Head (Vertical Statement)</span>
          <span className="font-bold uppercase tracking-wider text-[11px] text-muted-foreground font-mono">Amount (QAR)</span>
        </div>

        <div className={compact ? "p-4 space-y-4" : "p-5 space-y-5"}>
          {/* I. OPERATING REVENUE */}
          <div className="space-y-2">
            <div className="font-bold text-xs uppercase tracking-wider text-emerald-700 bg-emerald-500/10 px-3 py-1.5 rounded border border-emerald-500/20">
              I. Gross Rental &amp; Property Operating Revenue
            </div>
            <div className="divide-y border rounded-lg bg-background">
              {incomeLedgers.length === 0 ? (
                <div className="px-4 py-2 italic text-muted-foreground">No income postings in this period</div>
              ) : (
                incomeLedgers.map((l) => (
                  <div key={`${m.property}-rev-${l.code}`} className="flex justify-between items-center px-4 py-2">
                    <span><span className="font-mono text-muted-foreground mr-3">{l.code}</span>{l.name}</span>
                    <span className="font-mono font-medium">
                      {l.amount < 0 ? `(QAR ${fmtAmt(-l.amount)})` : `QAR ${fmtAmt(l.amount)}`}
                    </span>
                  </div>
                ))
              )}
              <div className="flex justify-between items-center px-4 py-2.5 bg-emerald-50/60 dark:bg-emerald-950/20 font-bold text-sm">
                <span>Total Operating Revenue (A)</span>
                <span className="text-emerald-600 font-mono text-base">
                  {m.totalRevenue < 0 ? `(QAR ${fmtAmt(-m.totalRevenue)})` : `QAR ${fmtAmt(m.totalRevenue)}`}
                </span>
              </div>
            </div>
          </div>

          {/* II. OPERATING EXPENSES */}
          <div className="space-y-2">
            <div className="font-bold text-xs uppercase tracking-wider text-rose-700 bg-rose-500/10 px-3 py-1.5 rounded border border-rose-500/20">
              II. Less: Operating, Maintenance &amp; Administrative Expenses
            </div>
            <div className="divide-y border rounded-lg bg-background">
              {expenseLedgers.length === 0 ? (
                <div className="px-4 py-2 italic text-muted-foreground">No expense postings in this period</div>
              ) : (
                expenseLedgers.map((l) => (
                  <div key={`${m.property}-exp-${l.code}`} className="flex justify-between items-center px-4 py-2">
                    <span><span className="font-mono text-muted-foreground mr-3">{l.code}</span>{l.name}</span>
                    <span className="font-mono font-medium">
                      {l.amount < 0 ? `(QAR ${fmtAmt(-l.amount)})` : `QAR ${fmtAmt(l.amount)}`}
                    </span>
                  </div>
                ))
              )}
              <div className="flex justify-between items-center px-4 py-2.5 bg-rose-50/60 dark:bg-rose-950/20 font-bold text-sm text-rose-600">
                <span>Total Operating Expenses (B)</span>
                <span className="font-mono text-base">
                  (QAR {fmtAmt(m.totalExpenses)})
                </span>
              </div>
            </div>
          </div>

          {/* III. NET PROFIT / LOSS */}
          <div className={`flex justify-between items-center font-bold text-sm px-4 py-3 rounded-lg border-2 ${isProfit ? "bg-emerald-500/10 border-emerald-500/30" : "bg-rose-500/10 border-rose-500/30"}`}>
            <span className="text-foreground">III. Net Operating {isProfit ? "Profit" : "Loss"} (A − B)</span>
            <span className={`font-mono text-base ${isProfit ? "text-emerald-600" : "text-rose-600"}`}>
              {m.netProfit < 0 ? "-" : ""}QAR {fmtAmt(Math.abs(m.netProfit))}
            </span>
          </div>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Property Wise Profit &amp; Loss (Detailed — Ledger-wise)</h3>
          <p className="text-xs text-muted-foreground">
            Showing all properties one by one with every income and expense ledger head for: {selectedPeriodLabel}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="h-8 text-xs w-[195px] bg-background">
              <Calendar className="h-3.5 w-3.5 mr-1.5 text-primary" />
              <SelectValue placeholder="Select Period" />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {periodOptions.map((p) => (
                <SelectItem key={p.value} value={p.value} className="text-xs">
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            size="sm"
            variant="outline"
            onClick={exportDetailedCSV}
            className="h-8 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-50"
          >
            <Download className="h-3.5 w-3.5" /> Export Excel / CSV
          </Button>

          <Button size="sm" variant="outline" onClick={() => window.print()} className="h-8 text-xs gap-1.5">
            <Printer className="h-3.5 w-3.5" /> Print Report
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={refreshFinanceData}
            disabled={isSyncing}
            className="h-8 text-xs gap-1.5"
            title="Refresh Ledger Transactions"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            {isSyncing ? "Syncing..." : "Refresh"}
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 rounded-lg border bg-muted/20 text-xs">
        <div className="flex items-center gap-3 w-full sm:w-auto flex-wrap">
          <div className="w-full sm:w-64">
            <Select value={selectedPropertyFilter} onValueChange={setSelectedPropertyFilter}>
              <SelectTrigger className="h-8 text-xs bg-background">
                <Building2 className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue placeholder="All Properties" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Properties (One by One)</SelectItem>
                {propertiesList.map((p) => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <Input
              placeholder="Search property..."
              className="h-8 pl-8 text-xs bg-background"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono">
          <span>Properties: <strong>{detailedList.length}</strong></span>
          <span>Revenue: <strong className="text-emerald-600">QAR {fmtAmt(portfolioSummary.totalRevenue)}</strong></span>
          <span>Expenses: <strong className="text-rose-600">(QAR {fmtAmt(portfolioSummary.totalExpenses)})</strong></span>
          <span>
            Net:{" "}
            <strong className={portfolioSummary.netProfit >= 0 ? "text-emerald-600" : "text-rose-600"}>
              {portfolioSummary.netProfit < 0 ? "-" : ""}QAR {fmtAmt(Math.abs(portfolioSummary.netProfit))}
            </strong>
          </span>
        </div>
      </div>

      {/* Property-by-Property Vertical Statements */}
      {detailedList.length === 0 ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">
          No income or expense postings found for the selected property / period.
        </Card>
      ) : (
        <div className="space-y-5">
          {detailedList.map((m) => renderPropertyStatement(m))}
        </div>
      )}

      {/* Printable Template */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          html, body { overflow: visible !important; height: auto !important; background: #ffffff !important; }
          body * { visibility: hidden; }
          #printable-property-pnl-detailed, #printable-property-pnl-detailed * {
            visibility: visible;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #printable-property-pnl-detailed {
            display: block !important;
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: #ffffff !important;
          }
        }
      `}} />
      <div id="printable-property-pnl-detailed" className="hidden text-left text-foreground bg-white p-6 space-y-5">
        <div className="w-full rounded-lg overflow-hidden border border-border/40 max-h-24 bg-white flex items-center justify-center">
          <img
            src={bannerUrl}
            alt={branding.companyName || "ZYNO Property Management System"}
            className="w-full h-auto max-h-24 object-contain"
          />
        </div>
        <div className="flex justify-between items-start border-b pb-3">
          <div>
            <h2 className="text-lg font-bold text-primary">{branding.companyName || "ZYNO Property Management System"}</h2>
            <p className="text-xs text-muted-foreground">Property-Wise Profit &amp; Loss Statement (Detailed — Ledger-wise)</p>
          </div>
          <div className="text-right text-xs">
            <p><strong>Period:</strong> {selectedPeriodLabel}</p>
            <p><strong>Properties:</strong> {detailedList.length}</p>
          </div>
        </div>
        <div className="space-y-4">
          {detailedList.map((m) => renderPropertyStatement(m, true))}
        </div>
      </div>
    </div>
  );
}
