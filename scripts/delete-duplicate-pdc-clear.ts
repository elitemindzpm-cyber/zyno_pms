/**
 * Removes the duplicate "PDC 1000001 Cleared" ledger entry (Dr bank 12000002 / Cr PDC In Hand 12900001, QR 4,400).
 * The same bank entry was already posted by the deposit voucher 1000001-3, so the bank balance and PDC In Hand
 * were both counted twice. The app refuses to delete a posted entry, so this runs directly against the database.
 * There is NO undo.
 *
 * Dry run (default):  npx tsx scripts/delete-duplicate-pdc-clear.ts
 * Delete:             npx tsx scripts/delete-duplicate-pdc-clear.ts --execute --confirm=DELETE-DUPLICATE
 */
import prisma from '../server/lib/prisma';

const EVENT_ID = '3e36962f-20b8-4ab7-acf0-f8bb3e0b6d31';

async function main() {
  const execute = process.argv.includes('--execute') && process.argv.includes('--confirm=DELETE-DUPLICATE');
  console.log(`Mode: ${execute ? 'EXECUTE (deletes)' : 'DRY RUN (nothing deleted)'}`);

  const event = await prisma.fin_accounting_events.findUnique({ where: { id: EVENT_ID } });
  if (!event || event.event_type !== 'PDC_CLEARED' || event.description !== 'PDC 1000001 Cleared' || Number(event.total_debit) !== 4400) {
    console.log('The expected duplicate event was not found as described. Nothing changed.');
    return;
  }
  const allCleared = await prisma.fin_accounting_events.count({ where: { event_type: 'PDC_CLEARED' } });
  if (allCleared !== 1) {
    console.log(`Expected exactly 1 PDC_CLEARED event, found ${allCleared}. Nothing changed.`);
    return;
  }
  const vouchers = await prisma.fin_vouchers.findMany({ where: { accounting_event_id: EVENT_ID } });
  const voucherIds = vouchers.map((v) => v.id);
  const eventLines = await prisma.fin_accounting_event_lines.findMany({ where: { event_id: EVENT_ID } });
  const voucherLines = voucherIds.length ? await prisma.fin_voucher_lines.count({ where: { voucher_id: { in: voucherIds } } }) : 0;

  console.log(`Event ${EVENT_ID}  ${event.description}  ${event.status}  ${String(event.posting_date).slice(0, 10)}`);
  for (const l of eventLines) console.log(`  ${l.account_code}  Dr ${l.debit}  Cr ${l.credit}`);
  for (const v of vouchers) console.log(`  voucher ${v.voucher_number}  ${v.total_amount}`);
  console.log(`  ${eventLines.length} event lines, ${vouchers.length} vouchers, ${voucherLines} voucher lines`);

  if (!execute) { console.log('Dry run only. Add --execute --confirm=DELETE-DUPLICATE to delete.'); return; }
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    if (voucherIds.length) {
      await tx.fin_voucher_lines.deleteMany({ where: { voucher_id: { in: voucherIds } } });
      await tx.fin_vouchers.deleteMany({ where: { id: { in: voucherIds } } });
    }
    await tx.fin_accounting_event_lines.deleteMany({ where: { event_id: EVENT_ID } });
    await tx.fin_accounting_events.deleteMany({ where: { id: EVENT_ID } });
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  });
  console.log('Deleted.');
}

main().catch((e) => { console.error('FAILED (nothing changed):', e?.message || e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
