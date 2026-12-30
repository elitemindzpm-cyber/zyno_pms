// server/services/finance.ts
// Sub-ledger reconciliation, asset depreciation and asset disposal.
import prisma from '../lib/prisma';
import { HttpError } from '../lib/errors';
import { num, money } from './leases';
import { postGlEvent } from './posting';
import { depreciationAccountsFor } from '../lib/asset-accounts';
import { depreciationMethodOf, depreciationTerms, nextMonthCharge } from '../lib/asset-depreciation';

// ── Reconciliation ──────────────────────────────────────────────────────────────
/**
 * Control-account reconciliation.
 *   subledger_total = Σ balances of the sub-ledger accounts under the control account
 *   gl_balance      = balance posted to the control account itself + subledger_total
 *   variance        = gl_balance − subledger_total  (= amounts posted directly to the control account)
 * Every control-account posting should carry a sub-ledger, so a zero variance is the expected state.
 */
export async function reconcileControl(controlCode: string) {
  const control = await prisma.fin_coa_accounts.findFirst({ where: { account_code: controlCode } });
  if (!control) throw new HttpError(404, `Control account ${controlCode} was not found`);
  const children = await prisma.fin_coa_accounts.findMany({ where: { parent_account_id: control.id } });
  const ids = [control.id, ...children.map((c) => c.id)];

  const sums = await prisma.fin_voucher_lines.groupBy({
    by: ['account_id'],
    where: { account_id: { in: ids } },
    _sum: { debit_amount: true, credit_amount: true },
    _count: { _all: true },
  });
  const balanceOf = (accountId: string) => {
    const s = sums.find((x) => x.account_id === accountId);
    return money(num(s?._sum.debit_amount) - num(s?._sum.credit_amount));
  };

  const direct = sums.find((x) => x.account_id === control.id);
  const directBalance = balanceOf(control.id);
  const subledgers = children.map((c) => ({
    account_code: c.account_code,
    account_name: c.account_name,
    balance: balanceOf(c.id),
  }));
  const subledgerTotal = money(subledgers.reduce((s, x) => s + x.balance, 0));
  const glBalance = money(directBalance + subledgerTotal);
  return {
    control_account: control.account_code,
    control_name: control.account_name,
    gl_balance: glBalance,
    subledger_total: subledgerTotal,
    variance: money(glBalance - subledgerTotal),
    direct_postings: direct?._count._all ?? 0,
    subledgers,
  };
}

// ── Assets ──────────────────────────────────────────────────────────────────────
// Live chart: 51106xxx depreciation expense and 11200xxx accumulated depreciation (by category), 11100xxx fixed
// asset cost (by category), 41301 Gain/Loss on sale of fixed assets, 12000 Bank.
const FIXED_ASSET_COST = '11100';
const GAIN_LOSS = '41301';
const BANK = '12000';

const periodEnd = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0, 12));   // last day of the month
};

/**
 * Posts depreciation for one asset, once per calendar month.
 *   { period }               one month's charge by the asset's own method (SLM or WDV)
 *   { posting_date, amount } the amount due up to that date, as shown on the depreciation screen
 * `method` changes the asset's saved method. The charge never takes the book value below salvage.
 */
export async function depreciateAsset(
  assetId: string,
  input: { period?: string; posting_date?: string; amount?: unknown; method?: string; description?: string } = {},
) {
  const postingDate = input.posting_date;
  if (postingDate && (!/^\d{4}-\d{2}-\d{2}$/.test(postingDate) || Number.isNaN(Date.parse(postingDate)))) throw new HttpError(400, 'posting_date must be YYYY-MM-DD');
  const per = postingDate?.slice(0, 7) ?? input.period ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(per)) throw new HttpError(400, 'period must be YYYY-MM');
  const found = await prisma.assets.findUnique({ where: { id: assetId } });
  if (!found) throw new HttpError(404, 'Asset not found');
  if (String(found.asset_status || '').toLowerCase() === 'disposed') throw new HttpError(409, 'Disposed assets are not depreciated');
  const asset = input.method ? { ...found, depreciation_method: input.method } : found;
  const method = depreciationMethodOf(asset.depreciation_method);
  if (method !== 'SLM' && method !== 'WDV') throw new HttpError(409, 'This asset\'s depreciation method is not calculated automatically');
  if (!(Number(asset.life_of_asset) > 0) && input.amount === undefined) throw new HttpError(400, 'Asset has no useful life set (life_of_asset)');

  const { cost, salvage } = depreciationTerms(asset);
  const accumulated = num(asset.closing_accumulated_depreciation);
  const left = money(Math.max(0, cost - accumulated - salvage));
  if (left <= 0) throw new HttpError(409, 'Asset is fully depreciated to salvage value');
  const amount = input.amount === undefined ? nextMonthCharge(asset, accumulated) : money(Number(input.amount));
  if (!(amount > 0)) throw new HttpError(400, 'The depreciation charge must be above zero');
  if (amount > left) throw new HttpError(400, `The charge is more than the ${left} left to depreciate`);

  const posted = await postGlEvent({
    eventType: 'MANUAL_JOURNAL', sourceType: 'DEPRECIATION', sourceId: assetId,
    idempotencyKey: `dep:${assetId}:${per}`, description: input.description?.trim() || `Depreciation ${per} - ${asset.asset_name}`,
    postingDate: postingDate ? new Date(`${postingDate}T12:00:00Z`) : periodEnd(per),
    lines: [
      { code: depreciationAccountsFor(asset.category).expense, debit: amount, credit: 0 },
      { code: depreciationAccountsFor(asset.category).accumulated, debit: 0, credit: amount },
    ],
  });
  if (posted.duplicate) throw new HttpError(409, `Depreciation for ${per} has already been posted`);

  const newAccumulated = money(accumulated + amount);
  const nbv = money(cost - newAccumulated);
  await prisma.assets.update({
    where: { id: assetId },
    data: { closing_accumulated_depreciation: newAccumulated, net_book_value: nbv, current_year_depreciation: { increment: amount }, ...(input.method ? { depreciation_method: input.method } : {}) },
  });
  return { asset_id: assetId, period: per, amount, accumulated_depreciation: newAccumulated, net_book_value: nbv, voucher: posted.voucherNumber };
}

/**
 * Disposal at sale_price. The cost and accumulated depreciation are removed, the sale proceeds are
 * banked, and the difference against NBV goes to the gain/loss account.
 */
export async function disposeAsset(assetId: string, input: { sale_price?: unknown; disposal_date?: string }) {
  const asset = await prisma.assets.findUnique({ where: { id: assetId } });
  if (!asset) throw new HttpError(404, 'Asset not found');
  if (String(asset.asset_status || '').toLowerCase() === 'disposed') throw new HttpError(409, 'Asset is already disposed');

  const cost = money(num(asset.purchase_cost));
  const accumulated = money(num(asset.closing_accumulated_depreciation));
  const nbv = money(cost - accumulated);
  const sale = money(num(input.sale_price));
  const gain = money(sale - nbv);
  const date = input.disposal_date ? new Date(`${input.disposal_date}`.slice(0, 10) + 'T12:00:00Z') : new Date();

  const lines: { code: string; debit: number; credit: number }[] = [];
  if (sale > 0) lines.push({ code: BANK, debit: sale, credit: 0 });
  if (accumulated > 0) lines.push({ code: depreciationAccountsFor(asset.category).accumulated, debit: accumulated, credit: 0 });
  // The cost account of the category, where purchases are booked; the group account when there is none.
  const costAccount = await prisma.fin_coa_accounts.findFirst({
    where: { account_code: { startsWith: FIXED_ASSET_COST }, account_level: 'SL', is_active: true, account_name: String(asset.category || '').trim() },
    select: { account_code: true },
  });
  lines.push({ code: costAccount?.account_code || FIXED_ASSET_COST, debit: 0, credit: cost });
  if (gain > 0) lines.push({ code: GAIN_LOSS, debit: 0, credit: gain });
  if (gain < 0) lines.push({ code: GAIN_LOSS, debit: -gain, credit: 0 });

  const posted = await postGlEvent({
    eventType: 'MANUAL_JOURNAL', sourceType: 'ASSET_DISPOSAL', sourceId: assetId,
    idempotencyKey: `dispose:${assetId}`, description: `Disposal - ${asset.asset_name}`,
    postingDate: date, lines,
  });

  await prisma.assets.update({
    where: { id: assetId },
    data: {
      asset_status: 'Disposed', disposal_value: sale, disposal_date: date,
      net_book_value: 0, closing_accumulated_depreciation: 0,
    },
  });
  return {
    asset_id: assetId, net_book_value_at_disposal: nbv, sale_price: sale,
    gain_on_disposal: gain > 0 ? gain : 0, loss_on_disposal: gain < 0 ? -gain : 0, voucher: posted.voucherNumber,
  };
}
