/**
 * OA25-13: M/s QATAR KENTZ (LS-2026-226) moved out on 30-09-2026 and a new tenant's lease (LS-L406) starts 01-12-2026.
 * Close the old lease with its real move-out date so no rent is billed after 30 Sep. The unit is left as is (new lease).
 * Dry run by default; APPLY=1 writes.
 */
import prisma from '../../../server/lib/prisma';
const j = (x: any) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
(async () => {
  const apply = process.env.APPLY === '1';
  const sel = () => prisma.$queryRawUnsafe(`select lease_number, lease_status, expiry_date, actual_vacate_date from leases where lease_number='LS-2026-226'`);
  console.log('before:', j(await sel()));
  if (apply) {
    const n = await prisma.$executeRawUnsafe(`update leases set lease_status='CLOSED', actual_vacate_date='2026-09-30' where lease_number='LS-2026-226' and lease_status='ACTIVE'`);
    console.log('updated', n, 'after:', j(await sel()));
  } else console.log('DRY RUN');
  await prisma.$disconnect();
})();
