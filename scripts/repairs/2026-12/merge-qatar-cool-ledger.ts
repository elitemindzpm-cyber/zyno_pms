/**
 * Merge the duplicate supplier ledger 21000113 "Qatar Cool" into 21000011.
 * Moves the one posting (PV-2026-000024) and its accounting-event line, then deactivates 21000113.
 * Dry run by default; APPLY=1 writes.
 */
import prisma from '../../../server/lib/prisma';
const FROM = '21000113', TO = '21000011';
const j = (x: any) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
(async () => {
  const apply = process.env.APPLY === '1';
  const q = (s: string, ...a: any[]) => prisma.$queryRawUnsafe(s, ...a) as Promise<any[]>;
  console.log('voucher lines:', j(await q(`select id, voucher_id, account_code, debit_amount, credit_amount from fin_voucher_lines where account_code in (?,?)`, FROM, TO)));
  console.log('event lines  :', j(await q(`select * from fin_accounting_event_lines where account_code in (?,?)`, FROM, TO)));
  console.log('fin_coa      :', j(await q(`select id, account_code, account_name, is_active from fin_coa_accounts where account_code in (?,?)`, FROM, TO)));
  console.log('coa_sl       :', j(await q(`select id, code, name, is_active from coa_sl where code in (?,?)`, FROM, TO)));
  if (!apply) { console.log('DRY RUN'); await prisma.$disconnect(); return; }
  await prisma.$transaction(async (tx: any) => {
    const a = await tx.$executeRawUnsafe(`update fin_voucher_lines set account_code=? where account_code=?`, TO, FROM);
    const b = await tx.$executeRawUnsafe(`update fin_accounting_event_lines set account_code=?, account_name='21000011 - Qatar Cool' where account_code=?`, TO, FROM);
    const c = await tx.$executeRawUnsafe(`update fin_coa_accounts set is_active=0 where account_code=?`, FROM);
    const d = await tx.$executeRawUnsafe(`update coa_sl set is_active=0 where code=?`, FROM);
    console.log('updated', { voucherLines: a, eventLines: b, finCoa: c, coaSl: d });
  });
  console.log('after voucher lines:', j(await q(`select account_code, count(*) n, sum(debit_amount) d, sum(credit_amount) c from fin_voucher_lines where account_code in (?,?) group by 1`, FROM, TO)));
  console.log('after coa:', j(await q(`select account_code, is_active from fin_coa_accounts where account_code in (?,?)`, FROM, TO)));
  await prisma.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
