/**
 * Client corrections of 29-12-2026. Dry run by default; APPLY=1 BACKUP=<file> writes, all or nothing.
 *  1. PQ50-303 (LS-L416): 13 cheques 150561-150573 were cancelled by mistake (JV-2026-000081). Back to In Hand, with
 *     the opposite entry Dr 12900001 / Cr 21400001.
 *  2. MN31-301 (LS-2026-114) and MN31-403 (LS-2026-119): tenants did not move out; they extended by one month.
 *     Reopened, end date 14-01-2027 at the same monthly rent, unit Occupied again.
 */
import fs from 'fs';
import prisma, { txn } from '../../../server/lib/prisma';
import { postManualVoucher } from '../../../server/lib/finance-rpc';

const APPLY = process.env.APPLY === '1';
const day = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? '').slice(0, 10));
const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x), 2);
const stop = (why: string): never => { throw new Error(`${why}; nothing written`); };
const NEW_END = '2027-01-14';
const MN31 = [['LS-2026-114', 'MN31-301'], ['LS-2026-119', 'MN31-403']];

(async () => {
  const q = (sql: string, ...a: any[]) => prisma.$queryRawUnsafe<any[]>(sql, ...a);

  const [l416] = await q(`select * from leases where lease_number = 'LS-L416' and deleted_at is null`);
  if (!l416 || l416.lease_status !== 'ACTIVE') stop('LS-L416 is not an active lease');
  const cheques = await q(`select * from fin_pdc_register where lease_id = ? and cheque_number between '150561' and '150573' order by cheque_number`, l416.id);
  const total = cheques.reduce((s, c) => s + Number(c.amount), 0);
  if (cheques.length !== 13 || total !== 88400 || cheques.some((c) => c.status !== 'Cancelled')) stop('PQ50-303 cheques are not the 13 cancelled cheques totalling 88,400');
  console.log(`PQ50-303: ${cheques.length} cheques QAR ${total} Cancelled -> In Hand; Dr 12900001 / Cr 21400001`);

  const extensions: any[] = [];
  for (const [number, code] of MN31) {
    const [l] = await q(`select l.*, c.full_name from leases l join customers c on c.id = l.customer_id where l.lease_number = ? and l.deleted_at is null`, number);
    if (!l || l.lease_status !== 'CLOSED' || day(l.expiry_date) !== '2026-12-14' || day(l.actual_vacate_date) !== '2026-12-14') stop(`${number} has changed since it was checked`);
    const [unit] = await q(`select * from units where id = ?`, l.unit_id);
    const [{ n }] = await q(`select count(*) n from leases where unit_id = ? and id <> ? and deleted_at is null and upper(lease_status) <> 'CLOSED' and expiry_date > '2026-12-14'`, l.unit_id, l.id);
    if (unit.unit_code !== code || unit.status !== 'Available' || Number(n)) stop(`${code} is no longer free for this lease`);
    const months = Number(l.lease_period_months);
    const monthly = Number(l.rental_amount) / months;
    const amount = monthly * (months + 1);
    console.log(`${number} ${code} ${l.full_name}: CLOSED -> ACTIVE, end 2026-12-14 -> ${NEW_END}, total ${Number(l.rental_amount)} -> ${amount} (${monthly}/month); unit -> Occupied`);
    extensions.push({ lease: l, unit, months: months + 1, amount });
  }

  if (!APPLY) { console.log('DRY RUN (nothing written)'); await prisma.$disconnect(); return; }
  if (!process.env.BACKUP) stop('Set BACKUP to a file path');
  fs.writeFileSync(process.env.BACKUP!, json({ lease_l416: l416, cheques, extensions }), { flag: 'wx' });

  process.env.DEFAULT_TENANT_ID = l416.tenant_id;
  await txn(async (tx) => {
    const posted = await postManualVoucher({
      voucher_date: new Date().toISOString().slice(0, 10), voucher_type: 'Journal',
      description: 'Reversal of JV-2026-000081 - lease LS-L416: 13 cheques 150561-150573 were cancelled by mistake (data repair)',
      lines: [
        { account_code: '12900001', debit: total, credit: 0, description: 'PDC restored' },
        { account_code: '21400001', debit: 0, credit: total, description: 'PDC restored' },
      ],
      property_id: l416.property_id, unit_id: l416.unit_id, customer_id: l416.customer_id, lease_id: l416.id,
      source_type: 'PDC_CANCEL_REVERSAL', source_id: l416.id, idempotency_key: `PDCRESTORE|${l416.id}|JV-2026-000081`,
    } as any, tx);
    for (const c of cheques) await tx.$executeRaw`UPDATE fin_pdc_register SET status = 'In Hand' WHERE id = ${c.id} AND status = 'Cancelled'`;
    for (const { lease: l, months, amount } of extensions) {
      await tx.$executeRaw`UPDATE leases SET lease_status = 'ACTIVE', actual_vacate_date = NULL, expiry_date = ${NEW_END},
        lease_period_months = ${months}, rental_amount = ${amount}, updated_at = NOW() WHERE id = ${l.id}`;
      await tx.$executeRaw`UPDATE units SET status = 'Occupied', lease_status = 'Leased', current_tenant = ${l.full_name}, contract_no = ${l.lease_number},
        contract_start_date = ${day(l.commencement_date)}, contract_end_date = ${NEW_END}, current_rent = ${amount} WHERE id = ${l.unit_id}`;
    }
    console.log(`Posted ${posted?.[0]?.voucher_number}`);
  });
  console.log('APPLIED');
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
