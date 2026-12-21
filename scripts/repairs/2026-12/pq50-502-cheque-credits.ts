/**
 * Two cheque credits for PQ50-502 (vouchers 1000011-37 and 1000012-42, 7,108 each) carried the unit but no tenant or
 * lease. Stamp them with Mr. Charly Joseph Wehbe's lease LS-2026-329. Dry run by default; APPLY=1 writes.
 */
import prisma from '../../../server/lib/prisma';
const j = (x: any) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
(async () => {
  const apply = process.env.APPLY === '1';
  const lease: any[] = await prisma.$queryRawUnsafe(`select id, customer_id, property_id, unit_id from leases where lease_number='LS-2026-329'`);
  if (lease.length !== 1) throw new Error('lease LS-2026-329 not found');
  const L = lease[0];
  const lines: any[] = await prisma.$queryRawUnsafe(`select l.id, v.voucher_number, l.credit_amount, l.customer_id, l.lease_id, l.unit_id from fin_voucher_lines l join fin_vouchers v on v.id=l.voucher_id where l.account_code like '12413%' and v.voucher_number in ('1000011-37','1000012-42')`);
  console.log(j(lines));
  const bad = lines.filter((x) => x.unit_id !== L.unit_id);
  if (lines.length !== 2 || bad.length) throw new Error('unexpected lines, aborting');
  if (apply) {
    const n = await prisma.$executeRawUnsafe(`update fin_voucher_lines set customer_id=?, lease_id=?, property_id=? where id in (${lines.map(() => '?').join(',')}) and customer_id is null`, L.customer_id, L.id, L.property_id, ...lines.map((x) => x.id));
    console.log('updated', n);
  } else console.log('DRY RUN');
  await prisma.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
