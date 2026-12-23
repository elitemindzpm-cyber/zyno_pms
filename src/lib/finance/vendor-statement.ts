/**
 * Supplier statement lines, taken from the general ledger so the statement always agrees with the supplier's balance.
 *
 * Every supplier has its own payable ledger (21000xxx, named after the supplier). The old statement matched payments by
 * looking for the invoice number inside the voucher narration, so on-account payments and multi-invoice payments
 * ("Invoice Settlement") never appeared.
 */
export interface StatementLedgerLine {
  id: string;
  date: string;
  account_code: string;
  account_name: string;
  reference: string;
  source: string;
  description: string;
  debit: number;
  credit: number;
  property_name?: string;
  tenant_name?: string;
}

export interface StatementInvoice {
  invoice_no: string;
  vendor: string;
  voucher_number?: string;
  property?: string;
  lines?: Array<{ account: string; property?: string; description?: string; amount: number }>;
}

export interface VendorStatementEvent {
  id: string;
  date: string;
  /** Voucher number: unique for every row's document. */
  refNo: string;
  /** Supplier invoice number, when the row is an invoice. */
  invoiceNo?: string;
  docType: "AP Invoice" | "GRN Accrual" | "Payment Voucher" | "Debit Note" | "Journal Entry";
  property: string;
  vendorName: string;
  description: string;
  debit: number;
  credit: number;
}

const CONTROL = "21000";
const key = (s?: string) => (s || "").trim().toLowerCase();
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const NO_PROPERTY = "All / Corporate";

export function isSupplierLedger(code: string): boolean {
  return code.startsWith(CONTROL) || code.startsWith("221");
}

export function buildVendorStatementEvents(ledger: StatementLedgerLine[], invoices: StatementInvoice[]): VendorStatementEvent[] {
  const byVoucher = new Map<string, StatementInvoice>();
  invoices.forEach((i) => {
    byVoucher.set(key(i.voucher_number || i.invoice_no), i);
  });

  const events: VendorStatementEvent[] = [];
  ledger.forEach((tx) => {
    if (!isSupplierLedger(tx.account_code)) return;
    const debit = Number(tx.debit) || 0;
    const credit = Number(tx.credit) || 0;
    if (!debit && !credit) return;
    const invoice = byVoucher.get(key(tx.reference));
    // A supplier's own ledger names the supplier. The shared control account does not, so use the invoice or the party.
    const ownLedger = tx.account_code.startsWith(CONTROL) && tx.account_code !== CONTROL;
    const vendorName = ((ownLedger ? tx.account_name : "") || invoice?.vendor || tx.tenant_name || "Unassigned Supplier").trim();
    const isGrn = /^GRN\b/i.test(tx.reference);
    const docType: VendorStatementEvent["docType"] =
      tx.source === "Payment Voucher" ? "Payment Voucher"
      : invoice && credit > 0 ? "AP Invoice"
      : isGrn ? "GRN Accrual"
      : tx.source === "Debit Note" || /^DN-/i.test(tx.reference) ? "Debit Note"
      : "Journal Entry";
    const base = { date: tx.date, refNo: tx.reference, docType, vendorName };

    const split = docType === "AP Invoice" ? (invoice?.lines || []).filter((l) => Number(l.amount) > 0) : [];
    if (split.length && Math.abs(round2(split.reduce((s, l) => s + Number(l.amount), 0)) - round2(credit)) < 0.01) {
      split.forEach((l, i) => events.push({
        ...base, id: `${tx.id}-${i}`, invoiceNo: invoice?.invoice_no,
        property: (l.property || invoice?.property || NO_PROPERTY).trim(),
        description: `${l.account}${l.description ? `: ${l.description}` : ""}`,
        debit: 0, credit: Number(l.amount),
      }));
      return;
    }
    events.push({
      ...base, id: tx.id, invoiceNo: docType === "AP Invoice" ? invoice?.invoice_no : undefined,
      property: (tx.property_name || (docType === "AP Invoice" ? invoice?.property : "") || NO_PROPERTY).trim(),
      description: tx.description, debit, credit,
    });
  });
  return events;
}
