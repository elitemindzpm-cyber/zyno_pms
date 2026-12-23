/**
 * One-off: gives the old TXN-… supplier settlements the next PV numbers and the old REV-INV-… reversals the next JV
 * numbers. Amounts, dates and accounts are not touched; the old number stays in the voucher's description and the audit log.
 *   npx tsx prisma/manual-migrations/2026-12-23-renumber-settlements-and-reversals.ts           (shows the plan, writes nothing)
 *   npx tsx prisma/manual-migrations/2026-12-23-renumber-settlements-and-reversals.ts --apply
 */
import 'dotenv/config';
import prisma from '../../server/lib/prisma';

const apply = process.argv.includes('--apply');

async function main() {
  await prisma.$transaction(async (tx: any) => {
    const rows: any[] = await tx.$queryRaw`
      SELECT id, voucher_number, voucher_type, DATE_FORMAT(voucher_date, '%Y') AS y, DATE_FORMAT(voucher_date, '%Y-%m-%d') AS d,
             total_amount, description, accounting_event_id
        FROM fin_vouchers
       WHERE (voucher_type = 'Payment' AND source_type = 'VENDOR_PAYMENT' AND voucher_number LIKE 'TXN-%')
          OR (voucher_type = 'Journal' AND source_type = 'EARLY_VACATE_REVERSAL' AND voucher_number LIKE 'REV-%')
       ORDER BY voucher_date, created_at`;
    const planned: Record<string, number> = {};
    for (const v of rows) {
      const [type, prefix] = v.voucher_type === 'Payment' ? ['payment', 'PV'] : ['journal', 'JV'];
      const seq = `voucher_${type}_${v.y}`;
      const old = String(v.voucher_number);
      let next = '';
      for (;;) {
        if (apply) await tx.$executeRaw`INSERT INTO app_sequences (name, current_value) VALUES (${seq}, 1) ON DUPLICATE KEY UPDATE current_value = current_value + 1`;
        const [s]: any[] = await tx.$queryRaw`SELECT current_value FROM app_sequences WHERE name = ${seq}`;
        planned[seq] = apply ? Number(s.current_value) : (planned[seq] ?? Number(s?.current_value || 0)) + 1;
        next = `${prefix}-${v.y}-${String(planned[seq]).padStart(6, '0')}`;
        const used: any[] = await tx.$queryRaw`SELECT id FROM fin_vouchers WHERE voucher_number = ${next} OR reference_no = ${next} LIMIT 1`;
        if (!used.length) break;
      }
      if (!apply) { console.log(`${old} -> ${next}  ${v.d}  ${Number(v.total_amount)}`); continue; }
      const description = String(v.description || '').includes(old) ? v.description : `${v.description || ''} | Ref: ${old}`;
      await tx.$executeRaw`UPDATE fin_vouchers SET voucher_number = ${next}, reference_no = ${next}, description = ${description} WHERE id = ${v.id}`;
      await tx.$executeRaw`UPDATE fin_accounting_events SET reference_number = ${next} WHERE id = ${v.accounting_event_id} AND reference_number = ${old}`;
      const receipts = await tx.$executeRaw`UPDATE fin_payment_receipts
        SET voucher_number = ${next}, receipt_number = REPLACE(receipt_number, ${old}, ${next}) WHERE voucher_number = ${old}`;
      await tx.$executeRaw`UPDATE fin_transaction_receipts SET reference_no = ${next} WHERE voucher_id = ${v.id} AND reference_no = ${old}`;
      const invoices = await tx.$executeRaw`UPDATE fin_ap_invoices SET payment_voucher_number = ${next} WHERE payment_voucher_number = ${old}`;
      await tx.security_audit_logs.create({
        data: {
          event_type: 'data_mutation', severity: 'info', action: 'RENUMBER_VOUCHER', resource: `fin_vouchers:${next}`,
          details: JSON.stringify({ voucher_id: v.id, old_number: old, new_number: next }),
        },
      });
      console.log(`${old} -> ${next}  ${v.d}  ${Number(v.total_amount)}  receipts:${receipts} invoices:${invoices}`);
    }
    console.log(`${rows.length} voucher(s)`);
  }, { timeout: 40000 });
  console.log(apply ? 'Saved.' : 'Plan only: nothing was changed. Add --apply to save.');
}

main().then(() => process.exit(0), (e) => { console.log(e.message); process.exit(1); });
