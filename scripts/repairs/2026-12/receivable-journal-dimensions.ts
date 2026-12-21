/**
 * Cheque clearings and bank transfers received in place of a cheque were posted as Journal vouchers whose Tenant
 * Receivables (12413xxx) lines carry the unit but no customer or lease, so they were missing from the customer
 * statement. This stamps the customer and lease of the lease running on that unit on the voucher date onto the
 * voucher's lines that lack them. Only lines with a unit and no customer / lease are touched; where several leases
 * overlap the voucher is listed as AMBIGUOUS and left alone, as is one with no lease on that date.
 * Dry run by default. APPLY=1 writes.
 */
import prisma from '../../../server/lib/prisma';
const APPLY = process.env.APPLY === '1';
(async () => {
  const vouchers: any[] = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT v.id, v.voucher_number, DATE(v.voucher_date) d, vl.unit_id
      FROM fin_voucher_lines vl JOIN fin_vouchers v ON v.id = vl.voucher_id
     WHERE vl.account_code LIKE '12413%' AND LOWER(v.status) = 'posted' AND v.voucher_type = 'Journal'
       AND vl.unit_id IS NOT NULL AND (vl.customer_id IS NULL OR vl.lease_id IS NULL)
       AND v.voucher_number NOT LIKE 'VCH-%'
     ORDER BY d`);
  let fixed = 0, noLease = 0, ambiguous = 0;
  for (const v of vouchers) {
    const date = new Date(v.d).toISOString().slice(0, 10);
    const leases: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, customer_id, property_id, lease_number FROM leases
        WHERE unit_id = ? AND deleted_at IS NULL AND commencement_date <= ? AND (expiry_date >= ? OR actual_vacate_date >= ?)
        ORDER BY commencement_date DESC`, v.unit_id, date, date, date);
    if (!leases.length) { noLease++; console.log(`NO LEASE ${v.voucher_number} ${date}`); continue; }
    if (leases.length > 1) { ambiguous++; console.log(`AMBIGUOUS ${v.voucher_number} ${date}: ${leases.map((l) => l.lease_number).join(', ')} -> skipped`); continue; }
    const l = leases[0];
    if (APPLY) {
      await prisma.$executeRawUnsafe(
        `UPDATE fin_voucher_lines SET customer_id = COALESCE(customer_id, ?), lease_id = COALESCE(lease_id, ?), property_id = COALESCE(property_id, ?)
          WHERE voucher_id = ? AND unit_id = ? AND (customer_id IS NULL OR lease_id IS NULL)`, l.customer_id, l.id, l.property_id, v.id, v.unit_id);
    }
    fixed++;
  }
  console.log(`${APPLY ? 'APPLIED' : 'DRY RUN'}: ${fixed} vouchers stamped, ${noLease} with no lease on that date, ${ambiguous} ambiguous (of ${vouchers.length})`);
  await prisma.$disconnect();
})();
