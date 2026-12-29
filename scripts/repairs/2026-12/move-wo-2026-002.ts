/**
 * WO-2026-002 (damaged tiles, Al Ameen Residence 71) was an October job entered on 28-12-2026, and its material
 * issue posted without a property. Moves the work order, issue and ledger entry to 31-10-2026 and books the
 * entry to the property and unit. Requested by the user. Dry run by default (writes the backup); APPLY=1 changes.
 */
import { writeFileSync } from 'fs';
import prisma from '../../../server/lib/prisma';
import { issuePlace } from '../../../server/lib/issue-place';

const WO = 'WO-2026-002';
const DAY = '2026-10-31';
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v), 2);
const same = (label: string, got: number, want: number) => { if (got !== want) throw new Error(`Expected ${want} ${label}, found ${got}`); };

(async () => {
  const db = prisma as any;
  const wo = await db.maintenance_work_orders.findFirst({ where: { wo_number: WO } });
  const usage = await db.material_usage.findMany({ where: { work_order_ref: WO } });
  same('material issues', usage.length, 1);
  const vouchers = await db.fin_vouchers.findMany({ where: { voucher_number: usage[0].voucher_ref } });
  same('vouchers', vouchers.length, 1);
  const voucherId = vouchers[0].id;
  const events = await db.fin_accounting_events.findMany({ where: { id: vouchers[0].accounting_event_id } });
  same('accounting events', events.length, 1);
  const voucherLines = await db.fin_voucher_lines.findMany({ where: { voucher_id: voucherId } });
  const eventLines = await db.fin_accounting_event_lines.findMany({ where: { event_id: events[0].id } });
  const receipts = await db.fin_transaction_receipts.findMany({ where: { voucher_id: voucherId } });
  const place = await issuePlace(prisma, wo.property, wo.unit_ref);
  if (!place.property_id || !place.unit_id) throw new Error('Property or unit not found');

  const locks = await db.module_period_locks.findMany({ where: { year: 2026, month: 10 } });
  if (locks.some((l: any) => l.status !== 'Open')) throw new Error(`October is closed: ${json(locks)}`);
  const periods = await prisma.$queryRawUnsafe<any[]>(`SELECT * FROM fin_posting_periods`);
  console.log('October locks:', locks.length, '| posting periods:', json(periods.filter((p) => json(p).includes('2026-10'))));
  console.log('moving', vouchers[0].voucher_number, 'from', vouchers[0].voucher_date.toISOString().slice(0, 10), 'to', DAY, '| place', place);
  console.log('rows:', { usage: usage.length, voucherLines: voucherLines.length, eventLines: eventLines.length, receipts: receipts.length });

  if (process.env.APPLY !== '1') {
    const file = '../../../Documents/wo-2026-002-move-backup-2026-12-29.json';
    writeFileSync(file, json({ wo, usage, vouchers, voucherLines, events, eventLines, receipts }));
    console.log(`DRY RUN. Backup written to ${file}`);
  } else {
    const date = new Date(`${DAY}T00:00:00.000Z`);
    await db.$transaction(async (tx: any) => {
      await tx.maintenance_work_orders.update({ where: { id: wo.id }, data: { scheduled_date: date, completed_date: date } });
      await tx.material_usage.update({ where: { id: usage[0].id }, data: { created_at: new Date(`${DAY}T12:00:00.000Z`) } });
      await tx.fin_vouchers.update({ where: { id: voucherId }, data: { voucher_date: date } });
      await tx.fin_voucher_lines.updateMany({ where: { voucher_id: voucherId }, data: place });
      await tx.fin_accounting_events.update({ where: { id: events[0].id }, data: { event_date: date, posting_date: date, ...place } });
      await tx.fin_accounting_event_lines.updateMany({ where: { event_id: events[0].id }, data: place });
      if (receipts.length) await tx.fin_transaction_receipts.updateMany({ where: { voucher_id: voucherId }, data: { receipt_date: date, ...place } });
    }, { timeout: 60000 });
    const lines = await db.fin_voucher_lines.findMany({ where: { voucher_id: voucherId } });
    console.log('Moved.', lines.map((l: any) => [l.account_code, String(l.debit_amount), String(l.credit_amount), l.property_id === place.property_id]));
  }
  await prisma.$disconnect();
})().catch(async (e) => { console.error('FAILED, nothing changed:', e?.message || e); process.exitCode = 1; await prisma.$disconnect(); });
