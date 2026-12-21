/**
 * Units left Occupied although every lease on them is closed/vacated (the settlement paths freed the unit on screen
 * only). BO61-39, MN31-301 and MN31-403 are set to Available and their tenant/contract fields cleared. A unit is only
 * touched if it has no live lease today. Dry run by default; APPLY=1 writes.
 */
import prisma from '../../../server/lib/prisma';
const CODES = ['BO61-39', 'MN31-301', 'MN31-403'];
(async () => {
  const apply = process.env.APPLY === '1';
  const today = new Date().toISOString().slice(0, 10);
  let n = 0;
  for (const code of CODES) {
    const units: any[] = await prisma.$queryRawUnsafe(`select id, status, current_tenant from units where unit_code = ?`, code);
    if (units.length !== 1) { console.log(`SKIP ${code}: matches ${units.length} units`); continue; }
    const u = units[0];
    const live: any[] = await prisma.$queryRawUnsafe(
      `select lease_number from leases where unit_id = ? and deleted_at is null
         and upper(lease_status) in ('ACTIVE','PENDING','FULLY_SIGNED','COLLECTION_COMPLETED','EXPIRING')
         and actual_vacate_date is null and expiry_date >= ?`, u.id, today);
    if (live.length) { console.log(`SKIP ${code}: live lease ${live[0].lease_number}`); continue; }
    console.log(`${apply ? 'FIX' : 'WOULD FIX'} ${code}: ${u.status} (${u.current_tenant}) -> Available`);
    if (apply) await prisma.$executeRawUnsafe(
      `update units set status='Available', lease_status='VACANT', current_tenant=NULL, contract_no=NULL,
         contract_start_date=NULL, contract_end_date=NULL, current_rent=NULL where id=?`, u.id);
    n++;
  }
  console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: ${n} units`);
  await prisma.$disconnect();
})();
