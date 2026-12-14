// One-off: CSH-REC-1000069 debited the per-unit "Cash - OS40-44" (121002713); move that line to Cash In Hand (12100001).
import prisma, { txn } from '../../../server/lib/prisma';
(async () => {
  const [acct]: any[] = await prisma.$queryRaw`SELECT id, account_code, account_name FROM fin_coa_accounts WHERE account_code = '12100001' LIMIT 1`;
  if (!acct) throw new Error('12100001 not found');
  const n = await txn(async (tx) => {
    const a = await tx.$executeRaw`UPDATE fin_voucher_lines l JOIN fin_vouchers v ON v.id = l.voucher_id
      SET l.account_id = ${acct.id}, l.account_code = '12100001', l.account_name = ${acct.account_name}
      WHERE v.voucher_number = 'CSH-REC-1000069' AND l.account_code = '121002713' AND l.debit_amount > 0`;
    const b = await tx.$executeRaw`UPDATE fin_accounting_event_lines el JOIN fin_vouchers v ON v.accounting_event_id = el.event_id
      SET el.account_id = ${acct.id}, el.account_code = '12100001', el.account_name = ${acct.account_name}
      WHERE v.voucher_number = 'CSH-REC-1000069' AND el.account_code = '121002713'`;
    return [a, b];
  });
  console.log('updated voucher lines / event lines:', n);
  const rows: any[] = await prisma.$queryRaw`SELECT l.account_code, l.account_name, l.debit_amount dr, l.credit_amount cr FROM fin_voucher_lines l JOIN fin_vouchers v ON v.id=l.voucher_id WHERE v.voucher_number='CSH-REC-1000069'`;
  console.log(rows.map(r => `${r.account_code} ${r.account_name} Dr ${r.dr} Cr ${r.cr}`).join('\n'));
  const left: any[] = await prisma.$queryRaw`SELECT COUNT(*) c FROM fin_voucher_lines WHERE account_code='121002713'`;
  console.log('lines still on 121002713:', String(left[0].c));
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
