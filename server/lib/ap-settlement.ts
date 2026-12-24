// How much of a payable invoice has been paid.
//
// A payment is recorded in fin_payment_receipts, and the invoice row carries its own paid_amount / status. The two could
// disagree: an invoice existed both in the finance register (fin_ap_invoices) and as a procurement copy
// (proc_ap_invoices), and a payment updated only the copy, so the register kept showing "Unpaid".
const round2 = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
};

export type ApStatus = 'Unpaid' | 'Partial' | 'Paid';

export function apSettlement(inv: { total: unknown; status?: unknown; paidAmount?: unknown; receiptsPaid?: unknown }): {
  paid: number; remaining: number; status: ApStatus;
} {
  const total = round2(inv.total);
  const markedPaid = String(inv.status ?? '').trim().toLowerCase() === 'paid';
  const recorded = Math.max(round2(inv.paidAmount), round2(inv.receiptsPaid));
  const paid = markedPaid ? total : Math.min(total, Math.max(0, recorded));
  const remaining = Math.max(0, round2(total - paid));
  return { paid, remaining, status: total > 0 && remaining <= 0.005 ? 'Paid' : paid > 0.005 ? 'Partial' : 'Unpaid' };
}

/**
 * How much of a goods receipt has been paid. Payments are made against the GRN, but an earlier version also generated
 * invoices from it, so a payment recorded on one of those is a payment of the GRN. They are the same money: the highest
 * figure counts, never the sum.
 */
export function grnSettlement(total: unknown, grnStatus: unknown, receiptsPaid: unknown,
  invoices: Array<{ status?: unknown; paid_amount?: unknown }> = []) {
  const settled = String(grnStatus ?? '').toUpperCase() === 'CLOSED' || invoices.some((i) => String(i.status ?? '').trim().toLowerCase() === 'paid');
  const onInvoices = Math.max(0, ...invoices.map((i) => round2(i.paid_amount)));
  return apSettlement({ total, status: settled ? 'Paid' : '', paidAmount: onInvoices, receiptsPaid });
}
