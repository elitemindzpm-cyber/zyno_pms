// server/lib/grn-assets.ts
// Fixed assets received on a goods receipt: which lines are assets, and the register rows they become.
// Pure functions, no database.
import { HttpError } from './errors';
import { money } from './money';

const ASSET_CODE = /^(AST|FUR|APP)-/;
/** One register row per unit, so each can be tagged and allocated on its own. */
const MAX_UNITS = 500;

/** An order line that is a fixed asset. Services are never one, whatever budget they are charged to. */
export const isAssetLine = (line: { item_type?: unknown; item_code?: unknown }, stockable = true): boolean =>
  ASSET_CODE.test(String(line.item_code || '')) || (stockable && String(line.item_type || '') === 'CAPEX');

export interface AssetTerms { category: string; method: string; lifeMonths: number | null; rate: number; salvage: number }

// Spelled as on the Assets screen.
const METHODS: Record<string, string> = { SLM: 'Straight Line Method (SLM)', WDV: 'Written Down Value (WDV)', NONE: 'None' };

/** Depreciation entered on the receipt. `salvage` is per unit. */
export function assetTerms(name: string, raw: any, fallbackCategory: unknown, unitCost: number): AssetTerms {
  const key = String(raw?.method || 'SLM').toUpperCase();
  const method = METHODS[key];
  if (!method) throw new HttpError(400, `${name}: choose a depreciation method`);
  const category = String(raw?.category || fallbackCategory || '').trim().slice(0, 200) || 'Other';
  if (key === 'NONE') return { category, method, lifeMonths: null, rate: 0, salvage: 0 };

  const years = Number(raw?.life_years ?? 5);
  const lifeMonths = Math.round(years * 12);
  if (!Number.isFinite(years) || lifeMonths < 1 || years > 100) throw new HttpError(400, `${name}: enter the useful life in years`);
  const salvage = money(Number(raw?.salvage_value ?? 0));
  if (!Number.isFinite(salvage) || salvage < 0) throw new HttpError(400, `${name}: salvage value cannot be negative`);
  if (salvage > unitCost) throw new HttpError(400, `${name}: salvage value is more than the cost of one unit (${unitCost})`);
  let rate = money(1200 / lifeMonths);
  if (key === 'WDV') {
    rate = Number(raw?.rate);
    if (!(rate > 0 && rate <= 100)) throw new HttpError(400, `${name}: enter a yearly rate between 0 and 100 for written down value`);
  }
  return { category, method, lifeMonths, rate, salvage };
}

/** Start of the register codes of one received line. */
export const assetTag = (grnNumber: string, lineNo: unknown): string =>
  `AST-${grnNumber.replace(/^GRN-/, '').replace(/[^A-Za-z0-9]+/g, '-')}-${lineNo}-`;

/** Register rows for one received line. Their costs always add up to the amount posted for the line. */
export function assetRows(
  line: { line_no: number; item_name: string; description?: string | null },
  accepted: number, amount: number, terms: AssetTerms,
  receipt: { grnNumber: string; poNumber: string; supplier: string; date: Date },
): any[] {
  if (!Number.isInteger(accepted) || accepted < 1) throw new HttpError(400, `${line.item_name}: fixed assets are received in whole units`);
  if (accepted > MAX_UNITS) throw new HttpError(400, `${line.item_name}: receive at most ${MAX_UNITS} assets at a time`);
  const each = Math.floor((amount / accepted) * 100) / 100;
  return Array.from({ length: accepted }, (_, i) => {
    // The last unit carries the rounding difference.
    const cost = i === accepted - 1 ? money(amount - each * (accepted - 1)) : each;
    return {
      asset_code: `${assetTag(receipt.grnNumber, line.line_no)}${i + 1}`,
      asset_name: line.item_name,
      category: terms.category,
      ownership_type: 'Company Owned',
      purchase_date: receipt.date,
      supplier: receipt.supplier,
      purchase_cost: cost, opening_cost: cost, total_asset_value: cost, net_book_value: cost,
      life_of_asset: terms.lifeMonths,
      depreciation_method: terms.method, depreciation_rate: terms.rate, salvage_value: Math.min(terms.salvage, cost),
      asset_condition: 'New', asset_status: 'Available',
      remarks: `Received on ${receipt.grnNumber} (PO: ${receipt.poNumber})`,
    };
  });
}

/** Fixed asset cost per category, for the receipt's ledger entry. */
export function costByCategory(items: Array<{ category: string; amount: number }>): Array<{ category: string; amount: number }> {
  const out = new Map<string, { category: string; amount: number }>();
  for (const i of items) {
    const key = i.category.toLowerCase();
    const row = out.get(key) ?? { category: i.category, amount: 0 };
    row.amount = money(row.amount + i.amount);
    out.set(key, row);
  }
  return [...out.values()].filter((r) => r.amount > 0);
}
