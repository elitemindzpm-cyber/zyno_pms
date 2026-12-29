/**
 * Client confirmation, 29-12-2026, on two leases closed by stuck-leases.ts:
 *   SLT-BK96-11-R2  tenant never moved out: lease back to ACTIVE, move-out date cleared, unit Occupied
 *   LS-2026-320     PQ50-401 vacated on 30-11-2026: correct the move-out date (December cheque stays cancelled)
 * Dry run by default; APPLY=1 writes. Saves the rows as they were to BACKUP (a file path) first.
 */
import fs from 'fs';
import prisma, { txn } from '../../../server/lib/prisma';
(async () => {
  const apply = process.env.APPLY === '1';
  const leases: any[] = await prisma.$queryRawUnsafe(
    `select l.*, c.full_name from leases l left join customers c on c.id = l.customer_id where l.lease_number in ('SLT-BK96-11-R2','LS-2026-320')`);
  const bk = leases.find((l) => l.lease_number === 'SLT-BK96-11-R2');
  const pq = leases.find((l) => l.lease_number === 'LS-2026-320');
  const day = (d: any) => d && new Date(d).toISOString().slice(0, 10);
  if (!bk || !pq || [bk, pq].some((l) => l.lease_status !== 'CLOSED' || day(l.actual_vacate_date) !== '2026-12-12'))
    throw new Error('Leases are not in the expected state (CLOSED, move-out 2026-12-12); nothing written');
  const [unit]: any[] = await prisma.$queryRawUnsafe(`select * from units where id = ?`, bk.unit_id);
  const [{ n }]: any[] = await prisma.$queryRawUnsafe(
    `select count(*) n from leases where unit_id = ? and id <> ? and deleted_at is null and upper(lease_status) = 'ACTIVE'`, bk.unit_id, bk.id);
  if (unit.status !== 'Available' || Number(n)) throw new Error('BK96-11 has changed since it was checked; nothing written');
  const rent = Number(bk.rental_amount) / Number(bk.lease_period_months);
  console.log(`${bk.lease_number}: CLOSED -> ACTIVE, move-out cleared; BK96-11 -> Occupied, ${bk.full_name}, rent ${rent}`);
  console.log(`${pq.lease_number}: move-out 2026-12-12 -> 2026-11-30`);
  if (apply) {
    if (!process.env.BACKUP) throw new Error('Set BACKUP to a file path');
    fs.writeFileSync(process.env.BACKUP, JSON.stringify({ leases, unit }, (_k, v) => (typeof v === 'bigint' ? String(v) : v), 2), { flag: 'wx' });
    await txn(async (tx) => {
      await tx.$executeRawUnsafe(`update leases set lease_status='ACTIVE', actual_vacate_date=null, updated_at=now() where id=?`, bk.id);
      await tx.$executeRawUnsafe(
        `update units set status='Occupied', lease_status='Leased', current_tenant=?, contract_no=?, contract_start_date=?, contract_end_date=?, current_rent=? where id=?`,
        bk.full_name, bk.lease_number, bk.commencement_date, bk.expiry_date, rent, bk.unit_id);
      await tx.$executeRawUnsafe(`update leases set actual_vacate_date='2026-11-30', updated_at=now() where id=?`, pq.id);
    });
  }
  console.log(apply ? 'APPLIED' : 'DRY RUN (nothing written)');
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
