/**
 * Units marked Available that have a live lease today (started, not ended, not closed, no move-out) are set to Occupied
 * with that lease's tenant, dates and rent. Does NOT touch units marked Occupied (a tenant may still be living there
 * after the lease end date). Dry run by default; APPLY=1 writes.
 */
import prisma from '../../../server/lib/prisma';
const j = (x: any) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
(async () => {
  const apply = process.env.APPLY === '1';
  const today = new Date().toISOString().slice(0, 10);
  const rows: any[] = await prisma.$queryRawUnsafe(`
    select u.id unit_id, u.unit_code, l.lease_number, l.commencement_date, l.expiry_date, l.rental_amount, c.full_name
    from units u
    join leases l on l.unit_id = u.id and l.deleted_at is null
      and upper(l.lease_status) in ('ACTIVE','PENDING','FULLY_SIGNED','COLLECTION_COMPLETED')
      and l.actual_vacate_date is null
      and l.commencement_date <= '${today}' and l.expiry_date >= '${today}'
    left join customers c on c.id = l.customer_id
    where u.status = 'Available'`);
  for (const r of rows) {
    console.log(`${apply ? 'FIX' : 'WOULD FIX'} ${r.unit_code} -> Occupied, ${r.lease_number}, ${r.full_name}`);
    if (apply) await prisma.$executeRawUnsafe(
      `update units set status='Occupied', lease_status='Leased', current_tenant=?, contract_no=?, contract_start_date=?, contract_end_date=?, current_rent=? where id=?`,
      r.full_name, r.lease_number, r.commencement_date, r.expiry_date, r.rental_amount, r.unit_id);
  }
  console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: ${rows.length} units`);
  await prisma.$disconnect();
})();
