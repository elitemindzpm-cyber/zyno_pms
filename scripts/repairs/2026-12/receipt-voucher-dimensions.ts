// One-off: Receipt Vouchers posted from Finance > Vouchers before 2026-12-20 carried no unit / customer / lease on
// their ledger lines, so they were missing from the customer's statement and the receivables ageing (the receipt sat
// in "unassigned"). The unit code is in the narration ("... — M/s QATAR KENTZ (OA22-03)"); this stamps the unit,
// customer, lease and property of the lease running on that unit on the voucher date onto every line of the voucher.
// Dry run by default. APPLY=1 writes.
import prisma from '../../../server/lib/prisma';
const APPLY = process.env.APPLY === '1';
const UNIT_RE = /\b([A-Z]{2}\d{2}-[A-Z0-9]+)\b/i;

(async () => {
  const vouchers: any[] = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT v.id, v.voucher_number, v.voucher_date, v.description
      FROM fin_vouchers v
      JOIN fin_voucher_lines vl ON vl.voucher_id = v.id
     WHERE v.voucher_type = 'Receipt' AND LOWER(v.status) = 'posted'
       AND vl.account_code LIKE '12413%' AND vl.unit_id IS NULL
     ORDER BY v.voucher_date`);
  let fixed = 0, skipped = 0;
  for (const v of vouchers) {
    const lineTexts: any[] = await prisma.$queryRawUnsafe(`SELECT description FROM fin_voucher_lines WHERE voucher_id = ?`, v.id);
    const text = [v.description, ...lineTexts.map((l) => l.description)].join(' ');
    const code = (text.match(UNIT_RE) || [])[1];
    if (!code) { skipped++; console.log(`SKIP ${v.voucher_number}: no unit code in narration`); continue; }
    const units: any[] = await prisma.$queryRawUnsafe(`SELECT id, property_id FROM units WHERE unit_ref = ?`, code.toUpperCase());
    if (units.length !== 1) { skipped++; console.log(`SKIP ${v.voucher_number}: unit ${code} matches ${units.length} units`); continue; }
    const unit = units[0];
    const date = new Date(v.voucher_date).toISOString().slice(0, 10);
    const leases: any[] = await prisma.$queryRawUnsafe(
      `SELECT id, customer_id, property_id, lease_number FROM leases
        WHERE unit_id = ? AND deleted_at IS NULL AND commencement_date <= ? AND (expiry_date >= ? OR actual_vacate_date >= ?)
        ORDER BY commencement_date DESC`, unit.id, date, date, date);
    if (!leases.length) { skipped++; console.log(`SKIP ${v.voucher_number}: no lease on ${code} at ${date}`); continue; }
    const lease = leases[0];
    console.log(`${APPLY ? 'FIX ' : 'WOULD FIX '}${v.voucher_number} -> ${code}, lease ${lease.lease_number}`);
    if (APPLY) {
      await prisma.$executeRawUnsafe(
        `UPDATE fin_voucher_lines SET unit_id = ?, customer_id = ?, lease_id = ?, property_id = COALESCE(property_id, ?)
          WHERE voucher_id = ? AND unit_id IS NULL`, unit.id, lease.customer_id, lease.id, lease.property_id || unit.property_id, v.id);
    }
    fixed++;
  }
  console.log(`${APPLY ? 'APPLIED' : 'DRY RUN'}: ${fixed} receipt vouchers, ${skipped} skipped, of ${vouchers.length}`);
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
