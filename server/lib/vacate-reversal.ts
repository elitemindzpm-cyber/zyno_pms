// Which rent is reversed when a tenant leaves early. No database access here.

const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Only a rent invoice that still stands: not a journal, and not a voucher that has been reversed. */
export function isRentInvoiceEvent(ev: { source_type?: unknown; reversed_by_event_id?: unknown }, meta: { accounting_origin?: unknown }): boolean {
  if (ev.reversed_by_event_id) return false;
  return String(meta?.accounting_origin || ev.source_type || '') === 'RENT_INVOICE';
}

/** Total of the posted credit notes per invoice number. */
export function creditsByInvoice(notes: Array<{ linked_invoice: unknown; amount: unknown }>): Map<string, number> {
  const out = new Map<string, number>();
  for (const n of notes) {
    const key = String(n.linked_invoice || '');
    out.set(key, money((out.get(key) || 0) + (Number(n.amount) || 0)));
  }
  return out;
}

/**
 * What is left to reverse once the invoice's credit notes are counted. The credit used is taken off the map, so two
 * entries sharing one invoice number never use the same credit twice.
 */
export function takeCredit(credited: Map<string, number>, invoiceNo: string, unearned: number): number {
  const available = credited.get(invoiceNo) || 0;
  const used = Math.min(available, Math.max(0, unearned));
  if (used > 0) credited.set(invoiceNo, money(available - used));
  return money(unearned - used);
}

/**
 * Why a credit note cannot be given on an invoice whose rent an early move-out has reversed, or null when it can.
 * Only what the move-out and earlier credit notes left standing may still be credited.
 */
export function creditNoteProblem(c: { invoiceNo: string; invoiceAmount: number; reversed: number; credited: number; amount: number; journals: string[] }): string | null {
  if (c.reversed <= 0) return null;
  const left = Math.max(0, money(c.invoiceAmount - c.reversed - c.credited));
  if (c.amount <= left + 0.005) return null;
  const by = c.journals.length ? ` (${c.journals.join(", ")})` : "";
  const start = `The early move-out already reversed QAR ${money(c.reversed).toLocaleString("en-US")} of invoice ${c.invoiceNo}${by}.`;
  return left > 0
    ? `${start} At most QAR ${left.toLocaleString("en-US")} can still be credited.`
    : `${start} Nothing is left to credit.`;
}
