// server/services/goods-return.ts
// Goods Return (GRR): accepted goods sent back to the supplier. One transaction saves the return, takes the goods out of
// the store or the asset register, and posts Dr Supplier / Cr the accounts the receipt had debited.
// "Replacement" also reopens the purchase order for the quantity.
import prisma, { txn } from '../lib/prisma';
import { HttpError } from '../lib/errors';
import { money } from '../lib/money';
import { postManualVoucher } from '../lib/finance-rpc';
import { ensureStockInventoryAccountTx, ensureVendorLedgerTx, GRN_INVENTORY_GL_CODE } from '../lib/vendor-ledger';
import { currentTenantId } from '../lib/tenant-context';
import { assertModulePeriodOpen } from '../lib/module-periods';
import { assetTag, isAssetLine } from '../lib/grn-assets';
import { qty, returnError } from '../lib/procurement-qty';
import { nextNumberTx, NON_STOCK_EXPENSE } from './procurement-flow';

/** True until the goods-return migration has been applied: balances must keep loading without it. */
const noReturnsTable = (e: any) => e?.code === 'P2021';

/** Value returned against each receipt, to take off what is owed on it. */
export async function returnedByGrn(client: any, grnIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!grnIds.length) return out;
  try {
    const rows = await client.proc_goods_returns.findMany({ where: { goods_receipt_id: { in: grnIds } } });
    for (const r of rows) out.set(r.goods_receipt_id, money((out.get(r.goods_receipt_id) || 0) + Number(r.total_amount)));
  } catch (e) { if (!noReturnsTable(e)) throw e; }
  return out;
}

export async function returnedForPoLine(client: any, poLineId: string): Promise<number> {
  try {
    const rows = await client.proc_grr_lines.findMany({ where: { purchase_order_line_id: poLineId } });
    return qty(rows.reduce((s: number, r: any) => s + Number(r.quantity), 0));
  } catch (e) { if (!noReturnsTable(e)) throw e; return 0; }
}

export async function listGoodsReturns() {
  try {
    const rows = await prisma.proc_goods_returns.findMany({ include: { proc_grr_lines: true }, orderBy: { created_at: 'desc' } });
    const numbers = rows.map((r) => r.voucher_number).filter(Boolean) as string[];
    const vouchers: any[] = numbers.length
      ? await prisma.fin_vouchers.findMany({ where: { voucher_number: { in: numbers } }, include: { fin_voucher_lines: true } })
      : [];
    const ledger = new Map(vouchers.map((v) => [v.voucher_number, v.fin_voucher_lines.map((l: any) => ({
      account_code: l.account_code, account_name: l.account_name, debit: Number(l.debit_amount), credit: Number(l.credit_amount),
    }))]));
    return rows.map((r) => ({ ...r, ledger: ledger.get(r.voucher_number as string) ?? [] }));
  } catch (e) { if (noReturnsTable(e)) return []; throw e; }
}

/** An asset unit that can still go back: unused, unassigned and never depreciated. */
const unused = (a: any) => String(a.asset_status || '').toLowerCase() === 'available'
  && !(Number(a.closing_accumulated_depreciation) > 0) && !(Number(a.opening_accumulated_depreciation) > 0)
  && !a.assigned_property_id && !a.assigned_unit_id && !a.assigned_employee_id;

/** Newest unit first, so the lowest numbers stay. */
const unitNo = (a: any) => Number(String(a.asset_code || '').split('-').pop()) || 0;

interface Booking {
  /** Ledger account the receipt debited for this line; the return credits it. */
  account: string | null;
  /** Asset register units that can go back, or null when the line is not a fixed asset. */
  assets: any[] | null;
  /** The store record, or null when the line is not kept in stock. */
  part: any | null;
}

/** How each receipt line was booked, so a return reverses the same account, store record and register rows. */
async function receiptBooking(client: any, grn: any, poLines: any[]): Promise<Map<string, Booking>> {
  const codes = grn.proc_grn_lines.map((l: any) => l.item_code).filter(Boolean);
  const items = codes.length
    ? await client.procurement_items.findMany({ where: { item_code: { in: codes } }, select: { item_code: true, is_stockable: true } })
    : [];
  const notStocked = new Set(items.filter((i: any) => i.is_stockable === false).map((i: any) => i.item_code));
  const entry = await client.fin_vouchers.findFirst({
    where: { voucher_type: 'Journal', OR: [{ source_id: grn.id }, { reference_no: grn.grn_number }] },
    include: { fin_voucher_lines: true },
  });
  const debits: any[] = (entry?.fin_voucher_lines ?? []).filter((l: any) => Number(l.debit_amount) > 0);

  const out = new Map<string, Booking>();
  for (const l of grn.proc_grn_lines) {
    const poLine = poLines.find((p) => p.id === l.purchase_order_line_id);
    const stockable = !notStocked.has(l.item_code);
    if (poLine && isAssetLine(poLine, stockable)) {
      const rows = await client.assets.findMany({ where: { asset_code: { startsWith: assetTag(grn.grn_number, poLine.line_no) } } });
      if (rows.length) {
        const category = String(rows[0].category || '').trim().toLowerCase();
        const hit = debits.find((d) => String(d.account_name || '').trim().toLowerCase() === category);
        out.set(l.id, { account: hit?.account_code ?? null, assets: rows.filter(unused).sort((a: any, b: any) => unitNo(b) - unitNo(a)), part: null });
        continue;
      }
    }
    if (!stockable && debits.some((d) => d.account_code === NON_STOCK_EXPENSE)) {
      out.set(l.id, { account: NON_STOCK_EXPENSE, assets: null, part: null });
      continue;
    }
    const part = l.item_code && stockable ? await client.inventory_parts.findFirst({ where: { sku: l.item_code } }) : null;
    out.set(l.id, { account: GRN_INVENTORY_GL_CODE, assets: null, part });
  }
  return out;
}

/** Debit less credit on a ledger account, from posted vouchers. */
async function accountBalance(code: string): Promise<number> {
  const tid = currentTenantId() ?? null; // raw SQL is not scoped to the organisation by itself
  const rows = await prisma.$queryRaw<Array<{ bal: any }>>`
    SELECT COALESCE(SUM(l.debit_amount - l.credit_amount), 0) AS bal
    FROM fin_voucher_lines l INNER JOIN fin_vouchers v ON v.id = l.voucher_id
    WHERE LOWER(v.status) = 'posted' AND l.account_code = ${code} AND (${tid} IS NULL OR v.tenant_id = ${tid})`;
  return money(rows[0]?.bal ?? 0);
}

/** What the return screen needs: quantities still returnable and the ledger accounts that will move. Read only. */
export async function goodsReturnContext(grnId: string) {
  const grn = await prisma.proc_goods_receipts.findUnique({ where: { id: grnId }, include: { proc_grn_lines: true } });
  if (!grn) throw new HttpError(404, 'Goods receipt not found');
  const vendor = await prisma.fin_vendors.findUnique({ where: { id: grn.vendor_id } });
  const accounts = await prisma.fin_coa_accounts.findMany({ where: { account_code: { startsWith: '21000' }, is_active: true } });
  const name = String(vendor?.name || '').trim().toLowerCase();
  const supplier = accounts.find((a: any) => a.account_code !== '21000' && String(a.account_name).trim().toLowerCase() === name);

  const before = new Map<string, number>();
  for (const r of (await listGoodsReturns()) as any[]) {
    if (r.goods_receipt_id !== grnId) continue;
    for (const l of r.proc_grr_lines) before.set(l.grn_line_id, qty((before.get(l.grn_line_id) ?? 0) + Number(l.quantity)));
  }
  const poLines = await prisma.proc_purchase_order_lines.findMany({ where: { purchase_order_id: grn.purchase_order_id } });
  const booking = await receiptBooking(prisma, grn, poLines);
  const lines = [...grn.proc_grn_lines].sort((a, b) => a.line_no - b.line_no).map((l) => {
    const info = booking.get(l.id)!;
    return {
      grn_line_id: l.id, item_name: l.item_name, uom: l.uom, unit_rate: Number(l.unit_rate ?? 0),
      accepted: Number(l.accepted_quantity ?? 0), returned: before.get(l.id) ?? 0,
      available: info.assets ? info.assets.length : info.part ? Number(info.part.quantity_on_hand ?? 0) : null,
      account_code: info.account, is_asset: !!info.assets,
    };
  });
  const codes = Array.from(new Set(lines.map((l) => l.account_code).filter(Boolean) as string[]));
  const named = await prisma.fin_coa_accounts.findMany({ where: { account_code: { in: codes } } });
  return {
    lines,
    supplier: {
      code: supplier?.account_code ?? null, name: supplier?.account_name ?? vendor?.name ?? 'Supplier',
      // Credit balance: what we owe this supplier. Negative means the supplier owes us.
      balance: supplier ? money(-(await accountBalance(supplier.account_code))) : 0,
    },
    accounts: await Promise.all(codes.map(async (code) => ({
      code, name: named.find((a: any) => a.account_code === code)?.account_name ?? code, balance: await accountBalance(code),
    }))),
  };
}

export async function returnGoods(b: any, userId: string | null) {
  return txn(async (tx) => {
    const tid = currentTenantId() ?? null;
    const grnId = String(b?.goods_receipt_id || '');
    // Lock the receipt so the same goods cannot be returned twice at once.
    await tx.$queryRaw`SELECT id FROM proc_goods_receipts WHERE id = ${grnId} FOR UPDATE`;
    const grn = await tx.proc_goods_receipts.findUnique({ where: { id: grnId }, include: { proc_grn_lines: true } });
    if (!grn) throw new HttpError(404, 'Goods receipt not found');
    if (!['APPROVED', 'CLOSED'].includes(String(grn.status))) throw new HttpError(409, `${grn.grn_number} is ${grn.status}, so nothing can be returned from it`);

    const settlement = String(b.settlement || '').toUpperCase();
    if (!['REPLACEMENT', 'CREDIT'].includes(settlement)) throw new HttpError(400, 'Choose replacement or credit');
    const reason = String(b.reason || '').trim().slice(0, 1000);
    if (!reason) throw new HttpError(400, 'Enter the reason for the return');
    const day = String(b.return_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError(400, 'Enter a valid return date');
    if (day < grn.grn_date.toISOString().slice(0, 10)) throw new HttpError(400, 'The return date is before the goods were received');
    await assertModulePeriodOpen('PROCUREMENT', day, tx);

    await tx.$queryRaw`SELECT id FROM proc_purchase_orders WHERE id = ${grn.purchase_order_id} FOR UPDATE`;
    const po = await tx.proc_purchase_orders.findUnique({ where: { id: grn.purchase_order_id } });
    if (!po) throw new HttpError(404, 'Purchase order not found');
    const poLines = await tx.proc_purchase_order_lines.findMany({ where: { purchase_order_id: po.id } });
    const earlier = await tx.proc_goods_returns.findMany({ where: { goods_receipt_id: grn.id }, include: { proc_grr_lines: true } });
    const before = new Map<string, number>();
    for (const r of earlier) for (const l of r.proc_grr_lines) before.set(l.grn_line_id, qty((before.get(l.grn_line_id) ?? 0) + Number(l.quantity)));
    const booking = await receiptBooking(tx, grn, poLines);

    const returning: Array<{ line: any; poLine: any; info: Booking; units: any[]; quantity: number; rate: number; amount: number }> = [];
    for (const raw of Array.isArray(b.lines) ? b.lines : []) {
      const quantity = qty(raw?.quantity);
      if (quantity === 0) continue;
      const line = grn.proc_grn_lines.find((l) => l.id === String(raw.grn_line_id));
      const poLine = line && poLines.find((p) => p.id === line.purchase_order_line_id);
      if (!line || !poLine) throw new HttpError(400, 'A returned item is not on this receipt');
      if (returning.some((r) => r.line.id === line.id)) throw new HttpError(400, `${line.item_name} is listed twice`);
      const info = booking.get(line.id)!;
      let available: number | null = info.assets ? info.assets.length : null;
      if (info.part) {
        const rows = await tx.$queryRaw<any[]>`SELECT quantity_on_hand FROM inventory_parts WHERE id = ${info.part.id} AND (${tid} IS NULL OR tenant_id = ${tid}) FOR UPDATE`;
        available = Number(rows[0]?.quantity_on_hand ?? 0);
      }
      const problem = returnError(line.item_name, line.accepted_quantity, before.get(line.id), quantity, available);
      if (problem) throw new HttpError(409, problem);
      if (!info.account) throw new HttpError(409, `${line.item_name}: its asset account on ${grn.grn_number} could not be matched. Dispose of it in Assets instead.`);
      const rate = Number(line.unit_rate ?? 0);
      const units = info.assets ? info.assets.slice(0, quantity) : [];
      // Assets go out at the cost the register holds for those units.
      const amount = info.assets ? money(units.reduce((s, a) => s + Number(a.purchase_cost ?? 0), 0)) : money(quantity * rate);
      returning.push({ line, poLine, info, units, quantity, rate, amount });
    }
    if (!returning.length) throw new HttpError(400, 'Enter a quantity to return for at least one item');

    // Stock leaves at the price it came in at, so the average cost of what stays is recalculated.
    for (const r of returning) {
      if (!r.info.part) continue;
      const rows = await tx.$queryRaw<any[]>`SELECT quantity_on_hand, unit_cost FROM inventory_parts WHERE id = ${r.info.part.id} FOR UPDATE`;
      const had = Number(rows[0]?.quantity_on_hand ?? 0);
      // Checked again here: two receipt lines can carry the same item code.
      if (r.quantity > had) throw new HttpError(409, `${r.line.item_name}: only ${had} in store`);
      const left = had - r.quantity;
      const cost = left > 0 ? Math.max(0, money((had * Number(rows[0].unit_cost ?? 0) - r.quantity * r.rate) / left)) : Number(rows[0].unit_cost ?? 0);
      await tx.$executeRaw`UPDATE inventory_parts SET quantity_on_hand = ${left}, unit_cost = ${cost} WHERE id = ${r.info.part.id}`;
    }

    if (settlement === 'REPLACEMENT') {
      // Each receipt line has its own order line, so the totals read above are current.
      for (const r of returning) {
        await tx.proc_purchase_order_lines.update({
          where: { id: r.poLine.id },
          data: {
            received_quantity: Math.max(0, qty(Number(r.poLine.received_quantity ?? 0) - r.quantity)),
            accepted_quantity: Math.max(0, qty(Number(r.poLine.accepted_quantity ?? 0) - r.quantity)),
          },
        });
      }
      if (String(po.status) === 'CLOSED') await tx.proc_purchase_orders.update({ where: { id: po.id }, data: { status: 'APPROVED' } });
    }

    const grrNumber = await nextNumberTx(tx, 'GRR');
    const total = money(returning.reduce((s, r) => s + r.amount, 0));
    const id = crypto.randomUUID();

    // Returned asset units leave the register, so they are not depreciated.
    const unitIds = returning.flatMap((r) => r.units.map((a) => a.id));
    if (unitIds.length) {
      await tx.assets.updateMany({
        where: { id: { in: unitIds } },
        data: { asset_status: 'Disposed', disposal_date: new Date(`${day}T00:00:00.000Z`), net_book_value: 0, remarks: `Returned to supplier on ${grrNumber} (GRN ${grn.grn_number})` },
      });
    }

    let voucher: string | null = null;
    let supplierCode: string | null = null;
    let firstCredit: string | null = null;
    if (total > 0) {
      const credits = new Map<string, number>();
      for (const r of returning) if (r.amount > 0) credits.set(r.info.account!, money((credits.get(r.info.account!) || 0) + r.amount));
      if (credits.has(GRN_INVENTORY_GL_CODE)) await ensureStockInventoryAccountTx(tx);
      const supplier = await ensureVendorLedgerTx(tx, { vendorId: grn.vendor_id });
      supplierCode = supplier.code;
      firstCredit = [...credits.keys()][0];
      const posted = await postManualVoucher({
        voucher_date: day, voucher_type: 'Journal', reference_no: grrNumber, idempotency_key: `PROC:GRR:${id}`,
        source_type: 'PROC_GRR', source_id: id, property_id: null,
        description: `GRR ${grrNumber} — ${supplier.name} (GRN: ${grn.grn_number})`,
        lines: [
          { account_code: supplier.code, debit: total, credit: 0, description: `Supplier Payable reduced — goods returned (${grrNumber})` },
          ...[...credits].map(([account_code, credit]) => ({ account_code, debit: 0, credit, description: `Goods returned (${grrNumber}, GRN: ${grn.grn_number})` })),
        ],
        created_by: userId,
      } as any, tx);
      voucher = (posted?.[0] as any)?.voucher_number ?? grrNumber;
    }

    await tx.proc_goods_returns.create({
      data: {
        id, grr_number: grrNumber, goods_receipt_id: grn.id, purchase_order_id: po.id, vendor_id: grn.vendor_id,
        return_date: new Date(`${day}T00:00:00.000Z`), settlement, reason, total_amount: total, voucher_number: voucher,
        supplier_account_code: supplierCode, stock_account_code: firstCredit, created_by: userId,
      },
    });
    await tx.proc_grr_lines.createMany({
      data: returning.map((r, i) => ({
        goods_return_id: id, grn_line_id: r.line.id, purchase_order_line_id: r.poLine.id, line_no: i + 1,
        item_code: r.line.item_code, item_name: r.line.item_name, uom: r.line.uom, quantity: r.quantity, unit_rate: r.rate, amount: r.amount,
      })),
    });
    return { id, grr_number: grrNumber, total_amount: total, settlement, voucher_number: voucher, supplier_account_code: supplierCode };
  });
}
