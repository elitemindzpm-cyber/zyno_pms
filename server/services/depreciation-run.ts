// Automatic month-end depreciation. After a month ends, every asset that has a cost, purchase date and useful life
// is charged what is due up to the last day of that month, as a Draft journal for review.
import prisma from '../lib/prisma';
import { depreciationAsOf, depreciationMethodOf } from '../lib/asset-depreciation';
import { depreciateAsset } from './finance';

/** The first month run automatically. Earlier months still unposted are caught up in it. */
const FIRST_PERIOD = '2026-12';

/** The last completed month, "2026-12", and its last day. */
export function lastCompletedMonth(today: Date): { period: string; end: string } {
  const end = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 0)).toISOString().slice(0, 10);
  return { period: end.slice(0, 7), end };
}

export async function runMonthlyDepreciation(today = new Date()) {
  const { period, end } = lastCompletedMonth(today);
  const none = { period, posted: 0, failed: 0, ran: false };
  if (period < FIRST_PERIOD) return none;
  // Once per month: a draft the accountant deletes must not come back an hour later.
  const marker = { action: 'DEPRECIATION_RUN', resource: `depreciation:${period}` };
  if (await prisma.security_audit_logs.findFirst({ where: marker, select: { id: true } })) return none;

  const assets = await prisma.assets.findMany({ where: { purchase_cost: { gt: 0 }, purchase_date: { not: null }, life_of_asset: { gt: 0 } } });
  let posted = 0;
  const failures: string[] = [];
  for (const asset of assets) {
    const method = depreciationMethodOf(asset.depreciation_method);
    if ((method !== 'SLM' && method !== 'WDV') || String(asset.asset_status || '').toLowerCase() === 'disposed') continue;
    const due = depreciationAsOf(asset, end).due;
    if (!(due > 0)) continue;
    try {
      const r = await depreciateAsset(asset.id, { posting_date: end, amount: due });
      await prisma.$executeRaw`UPDATE fin_vouchers SET entry_state = 'DRAFT' WHERE voucher_number = ${r.voucher}`;
      posted++;
    } catch (e: any) {
      if (e?.status !== 409) failures.push(`${asset.asset_code}: ${e?.message || e}`);   // 409: already posted for this month
    }
  }
  // A month that failed (closed period, inactive account) is tried again at the next tick.
  if (!failures.length) {
    await prisma.security_audit_logs.create({
      data: { event_type: 'data_mutation', severity: 'info', ...marker, details: JSON.stringify({ period, posted }) },
    });
  } else console.error(`[depreciation] ${period}: ${failures.length} asset(s) not posted. First: ${failures[0]}`);
  return { period, posted, failed: failures.length, ran: true };
}
