/**
 * Permanently deletes the named journal vouchers (header, lines, and the accounting event behind them).
 * The app refuses to delete a posted voucher, so this runs directly against the database. There is NO undo.
 *
 * Dry run (default):  npx tsx scripts/delete-journal-vouchers.ts
 * Delete:             npx tsx scripts/delete-journal-vouchers.ts --execute --confirm=DELETE-VOUCHERS
 */
import prisma from '../server/lib/prisma';

const VOUCHER_NUMBERS = ['VCH-JOU-3694', 'VCH-JOU-7390'];

async function main() {
  const execute = process.argv.includes('--execute') && process.argv.includes('--confirm=DELETE-VOUCHERS');
  const vouchers = await prisma.fin_vouchers.findMany({ where: { voucher_number: { in: VOUCHER_NUMBERS } } });
  console.log(`Mode: ${execute ? 'EXECUTE (deletes)' : 'DRY RUN (nothing deleted)'}`);
  if (vouchers.length !== VOUCHER_NUMBERS.length) {
    console.log(`Expected ${VOUCHER_NUMBERS.length} vouchers, found ${vouchers.length}. Nothing changed.`);
    return;
  }
  const ids = vouchers.map((v) => v.id);
  const eventIds = vouchers.map((v) => v.accounting_event_id).filter((x): x is string => !!x);
  for (const v of vouchers) console.log(`  ${v.voucher_number}  ${v.total_amount}  ${v.description}`);
  const lines = await prisma.fin_voucher_lines.count({ where: { voucher_id: { in: ids } } });
  console.log(`  ${lines} voucher lines, ${eventIds.length} accounting events`);
  if (!execute) { console.log('Dry run only. Add --execute --confirm=DELETE-VOUCHERS to delete.'); return; }
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    await tx.fin_voucher_lines.deleteMany({ where: { voucher_id: { in: ids } } });
    await tx.fin_vouchers.deleteMany({ where: { id: { in: ids } } });
    if (eventIds.length) {
      await tx.fin_accounting_event_lines.deleteMany({ where: { accounting_event_id: { in: eventIds } } });
      await tx.fin_accounting_events.deleteMany({ where: { id: { in: eventIds } } });
    }
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  });
  console.log('Deleted.');
}

main().catch((e) => { console.error('FAILED (nothing changed):', e?.message || e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
