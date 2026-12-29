// Payable ageing, built from the supplier ledgers (21000xxx) so it always agrees with the general ledger.
//
// The ageing used to read each invoice's own paid amount. A payment made "on account" (not against a chosen invoice)
// never changes that amount, so it was missing: the ledger showed 11,081.32 owed while the ageing showed 22,586.32.
const round2 = (n: unknown) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const key = (s: unknown) => String(s ?? '').trim().toLowerCase();

export interface ApLedgerLine {
  accountCode: string; accountName: string; voucherNumber: string; referenceNo?: string | null;
  date: string; description?: string | null; debit: number; credit: number; property?: string;
}
export interface ApInvoiceRow {
  id: string; invoiceNo: string; vendor: string; property: string; voucherNumber?: string | null;
  invoiceDate: string; dueDate: string; amount: number; paid: number; status: string;
}
/** A supplier payment recorded against a chosen invoice or goods receipt. */
export interface ApAllocation { voucherNumber: string; invoiceNumber: string; amount: number }
export interface ApAgeItem {
  id: string; invoiceNo: string; party: string; property: string; unit: string;
  invoiceDate: string; dueDate: string; amount: number; paid: number; out: number; status: string;
  desc?: string; canQuickSettle: boolean;
}

export function buildApAgeingItems(
  ledger: ApLedgerLine[], invoices: ApInvoiceRow[], allocations: ApAllocation[], asOf: string,
): ApAgeItem[] {
  const byVoucher = new Map(invoices.filter((i) => i.voucherNumber).map((i) => [key(i.voucherNumber), i]));
  const items: ApAgeItem[] = [];
  const posted = new Set<ApInvoiceRow>();

  const suppliers = new Map<string, ApLedgerLine[]>();
  for (const line of ledger) {
    // The shared control account names no supplier, so its lines are grouped by the invoice's supplier.
    const invoice = byVoucher.get(key(line.voucherNumber));
    const group = line.accountCode === '21000' ? `21000|${key(invoice?.vendor)}` : line.accountCode;
    const list = suppliers.get(group) || [];
    list.push(line);
    suppliers.set(group, list);
  }

  for (const lines of suppliers.values()) {
    type Open = ApAgeItem & { refs: string[] };
    const open = new Map<string, Open>();
    const debits = new Map<string, { amount: number; description: string }>();
    let supplier = '';

    for (const l of lines) {
      const invoice = byVoucher.get(key(l.voucherNumber));
      supplier = supplier || (l.accountCode === '21000' ? invoice?.vendor || 'Unassigned Supplier' : l.accountName);
      if (Number(l.debit) > 0) {
        const d = debits.get(l.voucherNumber) || { amount: 0, description: '' };
        d.amount = round2(d.amount + Number(l.debit));
        d.description = `${d.description} ${l.description || ''}`;
        debits.set(l.voucherNumber, d);
      }
      if (Number(l.credit) <= 0) continue;
      if (invoice) posted.add(invoice);
      const existing = open.get(l.voucherNumber);
      if (existing) {
        existing.amount = round2(existing.amount + Number(l.credit));
        existing.out = existing.amount;
        continue;
      }
      const invoiceNo = invoice?.invoiceNo || l.referenceNo || l.voucherNumber;
      open.set(l.voucherNumber, {
        id: invoice?.id || `gl-${l.voucherNumber}-${l.accountCode}`, invoiceNo,
        party: supplier, property: invoice?.property || l.property || '', unit: '',
        invoiceDate: invoice?.invoiceDate || l.date, dueDate: invoice?.dueDate || l.date,
        amount: round2(l.credit), paid: 0, out: round2(l.credit), status: invoice?.status || 'Posted',
        ...(invoice ? {} : { desc: l.description || undefined }),
        // Only a registered invoice has a "Settle Bill" action.
        canQuickSettle: Boolean(invoice),
        refs: [invoiceNo, l.voucherNumber, l.referenceNo].map(key).filter(Boolean),
      });
    }

    const bills = [...open.values()].sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate) || a.dueDate.localeCompare(b.dueDate));
    const apply = (bill: Open, amount: number) => {
      const used = round2(Math.min(bill.out, amount));
      bill.paid = round2(bill.paid + used);
      bill.out = round2(bill.out - used);
      return used;
    };

    // First each payment goes to the invoices it names; what is left pays the oldest bills.
    let onAccount = 0;
    for (const [voucherNumber, debit] of debits) {
      let left = debit.amount;
      const named = allocations
        .filter((a) => key(a.voucherNumber) === key(voucherNumber) && key(a.invoiceNumber) !== 'unallocated')
        .map((a) => ({ ref: key(a.invoiceNumber), amount: round2(a.amount) }));
      const settlementFor = /settlement for invoice\s+(.+?)\s*$/i.exec(debit.description.trim());
      if (!named.length && settlementFor) named.push({ ref: key(settlementFor[1]), amount: left });
      for (const n of named) {
        const bill = bills.find((b) => b.out > 0 && b.refs.includes(n.ref));
        if (bill) left = round2(left - apply(bill, Math.min(n.amount, left)));
      }
      onAccount = round2(onAccount + left);
    }
    for (const bill of bills) onAccount = round2(onAccount - apply(bill, onAccount));

    for (const { refs, ...bill } of bills) {
      if (bill.out <= 0.005) continue;
      // "Settle Bill" pays the invoice's own remaining amount, which would overpay one already part-paid on account.
      const invoice = bill.canQuickSettle ? invoices.find((i) => i.id === bill.id) : undefined;
      items.push({ ...bill, canQuickSettle: Boolean(invoice) && Math.abs(round2(invoice!.amount - invoice!.paid) - bill.out) < 0.01 });
    }
    if (onAccount > 0.005) {
      items.push({
        id: `advance-${lines[0].accountCode}-${key(supplier)}`, invoiceNo: 'Advance paid', party: supplier, property: '', unit: '',
        invoiceDate: asOf, dueDate: asOf, amount: 0, paid: onAccount, out: -onAccount, status: 'Advance', canQuickSettle: false,
      });
    }
  }

  // Invoices that never reached the ledger keep their own paid amount.
  for (const i of invoices) {
    if (posted.has(i) || key(i.status) === 'paid') continue;
    const out = round2(i.amount - i.paid);
    if (out <= 0.005) continue;
    items.push({
      id: i.id, invoiceNo: i.invoiceNo, party: i.vendor, property: i.property, unit: '', invoiceDate: i.invoiceDate,
      dueDate: i.dueDate, amount: i.amount, paid: i.paid, out, status: i.status, canQuickSettle: true,
    });
  }
  return items;
}
