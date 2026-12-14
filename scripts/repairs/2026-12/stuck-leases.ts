// One-off: close leases left ACTIVE after check-out released their unit, and cancel their in-hand cheques
// exactly as /api/accounting/cancel-lease-pdcs does. Run with APPLY=1 to write; otherwise dry run.
import prisma, { txn } from '../../../server/lib/prisma';
import { postManualVoucher } from '../../../server/lib/finance-rpc';
const APPLY = process.env.APPLY === '1';
(async () => {
  const leases: any[] = await prisma.$queryRawUnsafe(`select l.id, l.lease_number, l.tenant_id, l.customer_id, l.property_id, l.unit_id, u.unit_ref
    from leases l join units u on u.id=l.unit_id
    where l.deleted_at is null and upper(l.lease_status) in ('ACTIVE','PENDING')
      and (u.status in ('Available','Vacant') or upper(u.lease_status) in ('VACANT','CLOSED','TERMINATED')) order by u.unit_ref`);
  let totalCheques = 0, totalAmt = 0;
  for (const l of leases) {
    const cheques: any[] = await prisma.$queryRaw`SELECT id, cheque_number, amount FROM fin_pdc_register
      WHERE (lease_id = ${l.id} OR lease_id = ${l.lease_number}) AND LOWER(status) IN ('in hand','received','in_hand')`;
    const total = Math.round(cheques.reduce((s, c) => s + Number(c.amount || 0), 0) * 100) / 100;
    totalCheques += cheques.length; totalAmt += total;
    console.log(`${l.lease_number} ${l.unit_ref}: ${cheques.length} cheque(s) QAR ${total}`);
    if (!APPLY) continue;
    process.env.DEFAULT_TENANT_ID = l.tenant_id;
    await txn(async (tx) => {
      if (cheques.length && total > 0) {
        const ids = cheques.map((c) => String(c.id)).sort();
        await postManualVoucher({
          voucher_date: new Date().toISOString().slice(0, 10), voucher_type: 'Journal',
          description: `PDC Cancellation (${cheques.length} cheque${cheques.length === 1 ? '' : 's'}) - lease ${l.lease_number}: lease closed at check-out (data repair)`,
          lines: [
            { account_code: '21400001', debit: total, credit: 0, description: 'PDC cancelled' },
            { account_code: '12900001', debit: 0, credit: total, description: 'PDC cancelled' },
          ],
          property_id: l.property_id, unit_id: l.unit_id, customer_id: l.customer_id, lease_id: l.id,
          source_type: 'PDC_CANCEL', source_id: l.id, idempotency_key: `PDCCANCEL|${l.id}|${ids.join(',')}`,
        } as any, tx);
        for (const c of cheques) await tx.$executeRaw`UPDATE fin_pdc_register SET status = 'Cancelled' WHERE id = ${c.id}`;
      }
      await tx.$executeRaw`UPDATE leases SET lease_status = 'CLOSED', updated_at = NOW() WHERE id = ${l.id}`;
    });
  }
  console.log(`${APPLY ? 'APPLIED' : 'DRY RUN'}: ${leases.length} leases, ${totalCheques} cheques, QAR ${totalAmt}`);
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
