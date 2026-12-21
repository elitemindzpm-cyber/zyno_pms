/**
 * Applies the confirmed sheets:
 *   Documents/move-outs-to-confirm.csv   rows marked MOVED_OUT: lease closed with the given move-out date
 *   Documents/unit-status-to-confirm.csv rows with a status: unit set to Available / Reserved / Occupied
 * Rows left blank or marked STAYING are ignored. Closing a lease does not touch its unit; set the unit in the second
 * sheet (a unit with another open lease is never set Available). Invoices dated after a move-out are listed for reversal
 * in the app (Check-Out > Edit Move-Out). Dry run by default; APPLY=1 writes.
 */
import fs from 'fs';
import prisma from '../../../server/lib/prisma';
const parse = (f: string) => fs.readFileSync(f, 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map((l) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()));
(async () => {
  const apply = process.env.APPLY === '1';
  const today = new Date().toISOString().slice(0, 10);
  for (const [unit, lease, , , decision, date] of parse('Documents/move-outs-to-confirm.csv')) {
    if (String(decision).toUpperCase() !== 'MOVED_OUT') continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) { console.log(`SKIP ${lease}: needs a move-out date YYYY-MM-DD not in the future`); continue; }
    const inv: any[] = await prisma.$queryRawUnsafe(`select invoice_no, invoice_date, amount from fin_ar_invoices where lease_id=(select id from leases where lease_number=?) and invoice_date > ?`, lease, date);
    console.log(`${apply ? 'CLOSE' : 'WOULD CLOSE'} ${unit} ${lease} move-out ${date}` + (inv.length ? `  | invoices after that date to reverse: ${inv.map((i) => `${i.invoice_no} ${Number(i.amount)}`).join(', ')}` : ''));
    if (apply) await prisma.$executeRawUnsafe(`update leases set lease_status='CLOSED', actual_vacate_date=? where lease_number=? and upper(lease_status)='ACTIVE'`, date, lease);
  }
  for (const [unit, , status] of parse('Documents/unit-status-to-confirm.csv')) {
    const st = ({ available: 'Available', reserved: 'Reserved', occupied: 'Occupied' } as any)[String(status).toLowerCase()];
    if (!st) continue;
    const open: any[] = await prisma.$queryRawUnsafe(`select l.lease_number from leases l join units u on u.id=l.unit_id where u.unit_code=? and l.deleted_at is null and upper(l.lease_status) in ('ACTIVE','PENDING','FULLY_SIGNED') and l.actual_vacate_date is null and l.commencement_date <= ? and l.expiry_date >= ?`, unit, today, today);
    if (st === 'Available' && open.length) { console.log(`SKIP ${unit}: live lease ${open[0].lease_number} still on it`); continue; }
    console.log(`${apply ? 'SET' : 'WOULD SET'} ${unit} -> ${st}`);
    if (apply) await prisma.$executeRawUnsafe(st === 'Available'
      ? `update units set status='Available', lease_status='VACANT', current_tenant=null, contract_no=null, contract_start_date=null, contract_end_date=null, current_rent=null where unit_code=?`
      : `update units set status=?, lease_status=? where unit_code=?`,
      ...(st === 'Available' ? [unit] : [st, st === 'Reserved' ? 'RESERVED' : 'Leased', unit]));
  }
  console.log(apply ? 'APPLIED' : 'DRY RUN (nothing written)');
  await prisma.$disconnect();
})();
