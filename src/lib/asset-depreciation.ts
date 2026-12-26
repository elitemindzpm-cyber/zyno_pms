// Depreciation rules for fixed assets. The file exists twice, in src/lib and server/lib, because the web
// and API builds cannot import from each other. Keep both identical: tests/unit/asset-depreciation.test.ts checks.
//
// - The method and rate are the ones saved on the asset. life_of_asset is in MONTHS.
// - SLM: (cost - salvage) spread evenly over the useful life.
// - WDV: the rate is applied to the book value at the start of each asset year, spread over its 12 months.
//   What is left when the life ends stays as book value.
// - A month is charged at its month-end, and the month of purchase counts as a full month.
// - Book value never falls below the salvage value.

export type DepreciationMethod = 'SLM' | 'WDV' | 'UOP' | 'NONE';

export const METHOD_LABEL: Record<DepreciationMethod, string> = {
  SLM: 'Straight Line Method (SLM)',
  WDV: 'Written Down Value (WDV)',
  UOP: 'Units of Production',
  NONE: 'None',
};

export const DEFAULT_LIFE_MONTHS = 60;

export interface DepreciableAsset {
  purchase_cost?: unknown;
  salvage_value?: unknown;
  life_of_asset?: unknown;
  depreciation_method?: string | null;
  depreciation_rate?: unknown;
  purchase_date?: string | Date | null;
  closing_accumulated_depreciation?: unknown;
}

export interface DepreciationYear {
  year: number;
  months: number;
  from: string | null;   // YYYY-MM, null when the asset has no purchase date
  to: string | null;
  opening: number;
  charge: number;
  accumulated: number;
  closing: number;
}

const n = (v: unknown) => Number(v) || 0;
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Reads the method saved on the asset. Forms and imports have used several spellings. */
export function depreciationMethodOf(value: unknown): DepreciationMethod {
  const s = String(value ?? '').toLowerCase();
  if (/wdv|written|diminish|declin|reducing/.test(s)) return 'WDV';
  if (/units? of prod/.test(s)) return 'UOP';
  if (/^\s*(none|no\b)/.test(s)) return 'NONE';
  return 'SLM';
}

/** The values the calculation uses, after defaults. ratePct is the yearly rate. */
export function depreciationTerms(asset: DepreciableAsset) {
  const method = depreciationMethodOf(asset.depreciation_method);
  const cost = r2(Math.max(0, n(asset.purchase_cost)));
  const salvage = r2(Math.min(cost, Math.max(0, n(asset.salvage_value))));
  const savedRate = Math.max(0, n(asset.depreciation_rate));
  let lifeMonths = Math.round(n(asset.life_of_asset));
  if (!(lifeMonths > 0)) {
    lifeMonths = method === 'SLM' && savedRate > 0 ? Math.max(1, Math.round(1200 / savedRate)) : DEFAULT_LIFE_MONTHS;
  }
  // SLM follows the useful life. WDV uses the saved rate, or 150% of the straight-line rate when none is saved.
  const ratePct = method === 'SLM' ? r2(1200 / lifeMonths)
    : method === 'WDV' ? r2(Math.min(100, savedRate || 1800 / lifeMonths))
    : 0;
  return { method, cost, salvage, lifeMonths, ratePct };
}

const yearMonth = (d: DepreciableAsset['purchase_date']): [number, number] | null => {
  if (!d) return null;
  const m = /^(\d{4})-(\d{2})/.exec(d instanceof Date ? d.toISOString() : String(d));
  return m ? [Number(m[1]), Number(m[2]) - 1] : null;
};
const addMonths = ([y, m]: [number, number], k: number) => {
  const t = y * 12 + m + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

/** Year-by-year schedule over the asset's life. Empty when nothing is depreciated. */
export function depreciationSchedule(asset: DepreciableAsset): DepreciationYear[] {
  const { method, cost, salvage, lifeMonths, ratePct } = depreciationTerms(asset);
  if ((method !== 'SLM' && method !== 'WDV') || cost - salvage <= 0) return [];
  const start = yearMonth(asset.purchase_date);
  const rows: DepreciationYear[] = [];
  let accumulated = 0;
  for (let done = 0; done < lifeMonths; done += 12) {
    const months = Math.min(12, lifeMonths - done);
    const opening = r2(cost - accumulated);
    const next = method === 'SLM'
      ? r2(((cost - salvage) * (done + months)) / lifeMonths)
      : r2(Math.min(cost - salvage, accumulated + (opening * (ratePct / 100) * months) / 12));
    rows.push({
      year: rows.length + 1, months,
      from: start && addMonths(start, done), to: start && addMonths(start, done + months - 1),
      opening, charge: r2(next - accumulated), accumulated: next, closing: r2(cost - next),
    });
    accumulated = next;
    if (accumulated >= r2(cost - salvage)) break;
  }
  return rows;
}

/** Month-ends passed from the purchase month up to and including asOf (YYYY-MM-DD). */
export function monthsCharged(purchaseDate: DepreciableAsset['purchase_date'], asOf: string): number {
  const start = yearMonth(purchaseDate);
  const end = yearMonth(asOf);
  if (!start || !end) return 0;
  const day = Number(asOf.slice(8, 10));
  const lastDay = new Date(Date.UTC(end[0], end[1] + 1, 0)).getUTCDate();
  return Math.max(0, (end[0] - start[0]) * 12 + end[1] - start[1] + (day >= lastDay ? 1 : 0));
}

/** Position on a given date: what should have been charged, what has been posted, and what is still due. */
export function depreciationAsOf(asset: DepreciableAsset, asOf: string) {
  const terms = depreciationTerms(asset);
  const schedule = depreciationSchedule(asset);
  const months = monthsCharged(asset.purchase_date, asOf);
  const index = Math.floor(months / 12);
  const before = index > 0 ? schedule[Math.min(index, schedule.length) - 1]?.accumulated ?? 0 : 0;
  const row = schedule[index];
  const accumulated = row ? r2(before + (row.charge * Math.min(months % 12, row.months)) / row.months) : before;
  const posted = r2(n(asset.closing_accumulated_depreciation));
  return {
    ...terms,
    schedule,
    months,
    annualCharge: row?.charge ?? 0,
    monthlyCharge: row ? r2(row.charge / row.months) : 0,
    accumulated,
    bookValue: r2(terms.cost - accumulated),
    posted,
    due: r2(Math.max(0, accumulated - posted)),
  };
}

/** The next single month's charge for an asset that already has `accumulated` posted. */
export function nextMonthCharge(asset: DepreciableAsset, accumulated: number): number {
  const { cost, salvage } = depreciationTerms(asset);
  const row = depreciationSchedule(asset).find((y) => y.accumulated > accumulated);
  if (!row) return 0;
  return r2(Math.max(0, Math.min(row.charge / row.months, cost - salvage - accumulated)));
}
