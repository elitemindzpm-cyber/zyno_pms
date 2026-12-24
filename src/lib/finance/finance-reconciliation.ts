export interface BankAccountMatchInput {
  gl_code?: string | null;
  account_title?: string | null;
}

export interface TrialBalanceAccountEntry {
  code: string;
  name: string;
  balance: number;
}

/**
 * Matches a company bank account record to its Trial Balance GL account.
 * Configured `gl_code` is always authoritative so fuzzy name matching never
 * cross-wires a second bank row onto another bank's GL balance.
 */
export function resolveBankTrialBalanceMatch<T extends TrialBalanceAccountEntry>(
  account: BankAccountMatchInput,
  trialBalanceDetailed: T[],
  fallbackGlCode?: string
): T | undefined {
  const configuredCode = String(account.gl_code || "").trim();
  const targetCode = configuredCode || String(fallbackGlCode || "").trim();

  if (targetCode) {
    const exactMatch = trialBalanceDetailed.find(
      (entry) => String(entry.code || "").trim() === targetCode
    );
    if (exactMatch) return exactMatch;
  }

  // Only allow title-based fallback when no explicit gl_code is stored on the bank account.
  if (!configuredCode) {
    const titleNorm = String(account.account_title || "").trim().toLowerCase();
    if (titleNorm) {
      return trialBalanceDetailed.find(
        (entry) =>
          String(entry.code || "").startsWith("1200") &&
          String(entry.name || "").toLowerCase().includes(titleNorm)
      );
    }
  }

  return undefined;
}

export interface VoucherFilterCandidate {
  voucher_no?: string;
  voucher_type?: string;
  name?: string;
  method?: string;
  debit?: string;
  credit?: string;
  source_type?: string;
}

const MANUAL_JV_SOURCE_TYPES = new Set([
  "FINANCE_VOUCHER",
  "MANUAL_VOUCHER",
  "MANUAL_JOURNAL",
]);

/**
 * Identifies vouchers belonging to the manual Journal Vouchers Register
 * without pulling in system-generated Rent Invoices (`INV-*`) or PDC lifecycle postings.
 */
export function isManualJournalVoucher(voucher: VoucherFilterCandidate): boolean {
  const vchNo = String(voucher.voucher_no || "").trim().toUpperCase();
  const sourceType = String(voucher.source_type || "").trim().toUpperCase();
  const name = String(voucher.name || "").trim();
  const vchType = String(voucher.voucher_type || "").trim();

  if (vchNo.startsWith("INV-") || vchNo.startsWith("RENT-") || sourceType === "RENT_INVOICE" || sourceType === "AR_INVOICE") {
    return false;
  }
  if (
    sourceType.startsWith("PDC") ||
    vchNo.startsWith("VCH-PDC-") ||
    vchNo.startsWith("VCH-DEP-") ||
    vchNo.startsWith("VCH-CLR-") ||
    vchNo.startsWith("VCH-BNC-") ||
    vchNo.startsWith("VCH-RET-") ||
    vchNo.startsWith("VCH-CNL-") ||
    /^PDC\s+(Received|Deposited|Cleared|Returned|Bounced|Cancelled)\b/i.test(name)
  ) {
    return false;
  }
  if (sourceType === "SECURITY_DEPOSIT" || vchNo.startsWith("VCH-SD-")) {
    return false;
  }

  // Supplier invoices, credit / debit notes, goods receipts, accruals and money received are posted as journals too, but each has
  // its own register, so they are not journal entries here.
  if (
    ["AP_INVOICE", "PROC_GRN", "FINAL_SETTLEMENT", "VENDOR_PAYMENT", "MATERIAL_ISSUE", "ACCRUAL_SCHEDULE"].includes(sourceType) ||
    /^(CN|DN|PIV|APINV|GRN|CSH-REC|HR-PAY|RV|PV)-/.test(vchNo) ||
    // A voucher typed in as a journal is one whatever its description says.
    sourceType !== "FINANCE_VOUCHER" && /^(Invoice \S.* from\b|(Credit|Debit) Note\b|(Security|Kahramaa) Deposit Received|(Bank transfer|Cash) received\b)/i.test(name)
  ) {
    return false;
  }
  // Automatic postings (cheques, transfers) carry the generic source and a cheque or bank reference as their number.
  if (sourceType === "VOUCHER" && !/^(JV|JE|VCH-JOU)-/.test(vchNo)) return false;

  if (MANUAL_JV_SOURCE_TYPES.has(sourceType)) {
    if (vchNo.startsWith("VCH-PAY-") || vchNo.startsWith("PV-")) return false;
    if (vchNo.startsWith("VCH-REC-") || vchNo.startsWith("RV-")) return false;
    return vchType === "Journal Voucher" || !vchType || vchNo.startsWith("VCH-JOU-") || vchNo.startsWith("JV-") || vchNo.startsWith("JE-");
  }

  return (
    vchType === "Journal Voucher" ||
    vchNo.startsWith("VCH-JOU-") ||
    vchNo.startsWith("JV-") ||
    vchNo.startsWith("JE-") ||
    voucher.method === "Batch"
  );
}

/** Payment Voucher register: every payment, whether made from Payable Invoice or Payment Voucher. */
export function isPaymentRegisterVoucher(voucher: VoucherFilterCandidate): boolean {
  const no = String(voucher.voucher_no || "").trim().toUpperCase();
  const type = String(voucher.voucher_type || "");
  // A journal stays in the Journal register even when its narration says "Payment".
  if (no.startsWith("VCH-JOU-") || no.startsWith("JV-") || /journal/i.test(type)) return false;
  return type === "Payment Voucher" || type === "Payment" || no.startsWith("VCH-PAY-") || no.startsWith("PV-");
}

/** Receipt Voucher register: money received only. Journals, notes and invoices have their own tabs. */
export function isReceiptRegisterVoucher(voucher: VoucherFilterCandidate): boolean {
  const no = String(voucher.voucher_no || "").trim().toUpperCase();
  const name = String(voucher.name || "");
  const credit = String(voucher.credit || "");
  if (/^(JV|JE|VCH-JOU|REV|CN|DN|INV|PIV|APINV|GRN)-/.test(no)) return false;
  if (isPaymentRegisterVoucher(voucher)) return false;
  return (
    voucher.voucher_type === "Receipt Voucher" ||
    /^(VCH-REC|RV|CSH-REC)-/.test(no) ||
    name.includes("Receipt") ||
    name.includes("Direct Rent Collection") ||
    voucher.method === "PDC" ||
    voucher.method === "Cash" ||
    credit.includes("Income") ||
    credit.includes("Receivables")
  );
}

export interface PropertyRefRow {
  id: string;
  title?: string | null;
  property_code?: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCorporatePropertySelection(candidate?: string | null): boolean {
  const raw = String(candidate || "").trim().toLowerCase();
  if (!raw) return true;
  return (
    raw === "all" ||
    raw.startsWith("all /") ||
    raw.includes("head office") ||
    raw.includes("corporate") ||
    raw === "unassigned" ||
    raw === "general"
  );
}

/**
 * Resolves a UI property selection (property title, shorthand code like `MG90`,
 * or UUID) to a real `properties.id` UUID. Corporate / Head Office returns `undefined`
 * so the entry remains tagged at HQ level rather than attaching to a building.
 */
export function resolvePropertyUuid(
  propertyNameOrCode: string | null | undefined,
  propertyRows: PropertyRefRow[]
): string | undefined {
  const raw = String(propertyNameOrCode || "").trim();
  if (!raw || isCorporatePropertySelection(raw)) return undefined;
  if (UUID_REGEX.test(raw)) return raw;

  const lower = raw.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, "");

  const exact = propertyRows.find(
    (r) =>
      String(r.title || "").trim().toLowerCase() === lower ||
      String(r.property_code || "").trim().toLowerCase() === lower
  );
  if (exact?.id) return String(exact.id);

  // Match shorthand like "Al Ameen Residence 90" <-> "MG90" or stripped spacing
  const numSuffix = lower.match(/\b(\d{2,3})\b/)?.[1];
  const fuzzy = propertyRows.find((r) => {
    const titleCompact = String(r.title || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const codeCompact = String(r.property_code || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (titleCompact === compact || (codeCompact && codeCompact === compact)) return true;
    if (numSuffix && codeCompact && codeCompact.endsWith(numSuffix)) return true;
    return false;
  });

  return fuzzy?.id ? String(fuzzy.id) : undefined;
}

export interface PdcSummaryRow {
  amount?: number | string | null;
  status?: string | null;
  status_pdc?: string | null;
}

const INACTIVE_PDC_STATUSES = new Set([
  "cancelled",
  "canceled",
  "returned",
  "replaced",
  "void",
  "scheduled",
]);

/**
 * Computes both active PDC register value (excluding Cancelled / Returned / Replaced
 * and Scheduled placeholders) and gross filtered total so cancelled cheques cannot
 * silently inflate active PDC custody totals.
 */
export function computePdcTotals(pdcs: PdcSummaryRow[]): {
  activeTotal: number;
  grossTotal: number;
  activeCount: number;
  excludedCount: number;
} {
  let activeTotal = 0;
  let grossTotal = 0;
  let activeCount = 0;
  let excludedCount = 0;

  for (const row of pdcs) {
    const amt = Number(row?.amount) || 0;
    const status = String(row?.status || row?.status_pdc || "").trim().toLowerCase();
    grossTotal += amt;
    if (INACTIVE_PDC_STATUSES.has(status)) {
      excludedCount += 1;
    } else {
      activeTotal += amt;
      activeCount += 1;
    }
  }

  return { activeTotal, grossTotal, activeCount, excludedCount };
}
