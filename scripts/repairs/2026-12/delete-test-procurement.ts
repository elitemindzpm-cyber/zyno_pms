/**
 * Deletes the test purchase requests, orders and goods receipts of 22-26 Dec 2026, with their ledger vouchers,
 * supplier invoices and the one stock item they created. Requested by the user; there is no undo in the app.
 * PO-2026-000014 / GRN-2026/01/00002 are real and are not touched.
 * Dry run by default (writes the backup only); APPLY=1 deletes.
 */
import { writeFileSync } from 'fs';
import prisma from '../../../server/lib/prisma';

const PRS = ['PR-2026-000002', 'PR-2026-000003'];
const POS = ['PO-2026-000003', 'PO-2026-000004', 'PO-2026-000009', 'PO-2026-000012', 'PO-2026-000013'];
const GRNS = ['GRN-2026-000003', 'GRN-2026-000004', 'GRN-2026-000005', 'GRN-2026-000014', 'GRN-2026-000015',
  'GRN-2026-000016', 'GRN-2026-000017', 'GRN-2026/01/00001'];
const PART_SKU = 'ITEM-0005';

const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v), 2);
const same = (label: string, got: number, want: number) => { if (got !== want) throw new Error(`Expected ${want} ${label}, found ${got}`); };

(async () => {
  const apply = process.env.APPLY === '1';
  const db = prisma as any;

  const prs = await db.proc_purchase_requests.findMany({ where: { doc_number: { in: PRS } } });
  const pos = await db.proc_purchase_orders.findMany({ where: { doc_number: { in: POS } } });
  const grns = await db.proc_goods_receipts.findMany({ where: { grn_number: { in: GRNS } } });
  same('requests', prs.length, PRS.length);
  same('orders', pos.length, POS.length);
  same('receipts', grns.length, GRNS.length);
  const prIds = prs.map((r: any) => r.id);
  const poIds = pos.map((r: any) => r.id);
  const grnIds = grns.map((r: any) => r.id);

  // Nothing outside this list may hang off these documents.
  same('other receipts on these orders', await db.proc_goods_receipts.count({ where: { purchase_order_id: { in: poIds }, id: { notIn: grnIds } } }), 0);
  same('other orders on these requests', await db.proc_purchase_orders.count({ where: { purchase_request_id: { in: prIds }, id: { notIn: poIds } } }), 0);
  same('shipments on these orders', await db.proc_shipments.count({ where: { purchase_order_id: { in: poIds } } }), 0);

  const prLines = await db.proc_purchase_request_lines.findMany({ where: { purchase_request_id: { in: prIds } } });
  const poLines = await db.proc_purchase_order_lines.findMany({ where: { purchase_order_id: { in: poIds } } });
  const grnLines = await db.proc_grn_lines.findMany({ where: { goods_receipt_id: { in: grnIds } } });
  const vouchers = await db.fin_vouchers.findMany({ where: { source_type: { in: ['PROC_GRN', 'PROC_GRN_REVERSAL'] }, source_id: { in: grnIds } } });
  const voucherIds = vouchers.map((v: any) => v.id);
  const eventIds = vouchers.map((v: any) => v.accounting_event_id).filter(Boolean);
  const voucherLines = await db.fin_voucher_lines.findMany({ where: { voucher_id: { in: voucherIds } } });
  const events = await db.fin_accounting_events.findMany({ where: { id: { in: eventIds } } });
  const eventLines = await db.fin_accounting_event_lines.findMany({ where: { event_id: { in: eventIds } } });
  const invoices = await db.proc_ap_invoices.findMany({ where: { OR: [{ grn_number: { in: GRNS } }, { po_number: { in: POS } }] } });
  const paid = invoices.filter((i: any) => !['DRAFT', 'CANCELLED'].includes(String(i.status)));
  same('approved or paid supplier invoices', paid.length, 0);
  // The stock item goes only while it still holds just the one test unit.
  const parts = await db.inventory_parts.findMany({ where: { sku: PART_SKU, quantity_on_hand: 1 } });

  const backup = { prs, prLines, pos, poLines, grns, grnLines, vouchers, voucherLines, events, eventLines, invoices, parts };
  for (const [k, v] of Object.entries(backup)) console.log(k.padEnd(14), (v as any[]).length);
  console.log('vouchers:', vouchers.map((v: any) => v.voucher_number).sort().join(', '));
  const net = new Map<string, number>();
  for (const l of voucherLines) net.set(l.account_code, (net.get(l.account_code) ?? 0) + Number(l.debit_amount ?? 0) - Number(l.credit_amount ?? 0));
  console.log('ledger balance removed (debit - credit):', Object.fromEntries(net));

  const file = 'Documents/test-procurement-delete-backup-2026-12-28.json';
  if (!apply) {
    writeFileSync(file, json(backup));
    console.log(`DRY RUN. Backup written to ${file}`);
  } else {
    await db.$transaction(async (tx: any) => {
      const del = async (model: string, rows: any[]) => {
        if (!rows.length) return;
        const r = await tx[model].deleteMany({ where: { id: { in: rows.map((x) => x.id) } } });
        same(`deleted rows in ${model}`, r.count, rows.length);
      };
      await del('proc_ap_invoices', invoices);
      // Vouchers and accounting events reference each other, so the voucher side is unlinked first.
      await tx.fin_vouchers.updateMany({ where: { id: { in: voucherIds } }, data: { accounting_event_id: null } });
      await del('fin_accounting_event_lines', eventLines);
      await del('fin_accounting_events', events);
      await del('fin_voucher_lines', voucherLines);
      await del('fin_vouchers', vouchers);
      await del('proc_grn_lines', grnLines);
      await del('proc_goods_receipts', grns);
      await del('proc_purchase_order_lines', poLines);
      await del('proc_purchase_orders', pos);
      await del('proc_purchase_request_lines', prLines);
      await del('proc_purchase_requests', prs);
      await del('inventory_parts', parts);
    }, { timeout: 60000 });
    console.log('Deleted.');
    console.log('left:', {
      requests: await db.proc_purchase_requests.count({ where: { id: { in: prIds } } }),
      orders: await db.proc_purchase_orders.count({ where: { id: { in: poIds } } }),
      receipts: await db.proc_goods_receipts.count({ where: { id: { in: grnIds } } }),
      vouchers: await db.fin_vouchers.count({ where: { source_id: { in: grnIds } } }),
    });
    console.log('remaining orders:', (await db.proc_purchase_orders.findMany({ select: { doc_number: true } })).map((r: any) => r.doc_number));
    console.log('remaining receipts:', (await db.proc_goods_receipts.findMany({ select: { grn_number: true } })).map((r: any) => r.grn_number));
  }
  await prisma.$disconnect();
})().catch(async (e) => { console.error('FAILED, nothing deleted:', e?.message || e); process.exitCode = 1; await prisma.$disconnect(); });
