// One-off: post the missing bank-deposit leg of cheque 1000023 (OS41-24, QAR 3,692), deposited to CBQ on 2026-11-01.
import prisma, { txn } from '../../../server/lib/prisma';
import { postManualVoucher } from '../../../server/lib/finance-rpc';
(async () => {
  const org = '00000000-0000-0000-0000-000000000003';
  const unitId = '490874bc-ed78-11f1-b14b-1a5bc3106dc0';
  process.env.DEFAULT_TENANT_ID = org;
  const [u]: any[] = await prisma.$queryRaw`SELECT property_id, unit_ref FROM units WHERE id = ${unitId}`;
  const [lease]: any[] = await prisma.$queryRaw`SELECT id, customer_id FROM leases WHERE lease_number = 'LS-2026-291'`;
  const res = await txn((tx) => postManualVoucher({
    voucher_date: '2026-11-01', voucher_type: 'Journal', reference_no: '1000023',
    description: `PDC Deposited to Commercial Bank of Qatar – 1000023 – ${u.unit_ref}`,
    lines: [
      { account_code: '12000002', debit: 3692, credit: 0, description: 'CBQ Bank - Commercial Bank of Qatar' },
      { account_code: '12900001', debit: 0, credit: 3692, description: 'PDC In Hand' },
    ],
    property_id: u.property_id, unit_id: unitId, customer_id: lease?.customer_id, lease_id: lease?.id,
    source_type: 'VOUCHER', idempotency_key: `PDC-DEPOSIT|${org}|${unitId}|1000023|3692`,
  } as any, tx));
  await prisma.$executeRaw`UPDATE fin_pdc_register SET deposit_date = '2026-11-01' WHERE id = 1704`;
  console.log(JSON.stringify(res));
  const rows: any[] = await prisma.$queryRaw`SELECT v.voucher_number, DATE_FORMAT(v.voucher_date,'%Y-%m-%d') d, l.account_code, l.debit_amount dr, l.credit_amount cr FROM fin_vouchers v JOIN fin_voucher_lines l ON l.voucher_id=v.id WHERE v.description LIKE '%1000023 – OS41-24%' ORDER BY v.voucher_date`;
  console.log(rows.map(r => `${r.voucher_number} ${r.d} ${r.account_code} Dr ${r.dr} Cr ${r.cr}`).join('\n'));
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
