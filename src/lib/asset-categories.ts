// Dropdown options for asset category and subcategory: the values in Masters plus those already on assets.
import type { MasterEntry } from "./dynamic-masters-service";

type AssetRow = { category?: string | null; subcategory?: string | null };

const sameText = (a?: string | null, b?: string | null) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** Drops blanks and case-insensitive repeats; the first spelling wins. */
function unique(values: (string | null | undefined)[]): string[] {
  const seen = new Map<string, string>();
  for (const v of values) {
    const text = v?.trim();
    if (text && !seen.has(text.toLowerCase())) seen.set(text.toLowerCase(), text);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function assetCategoryOptions(master: string[], assets: AssetRow[], current?: string): string[] {
  return unique([...master, ...assets.map((a) => a.category), current]);
}

/** With no category chosen, every subcategory is listed. Master values without a category are always listed. */
export function assetSubcategoryOptions(
  master: MasterEntry[],
  assets: AssetRow[],
  category?: string,
  current?: string,
): string[] {
  const fits = (parent?: string | null) => !category || !parent || sameText(parent, category);
  return unique([
    ...master.filter((m) => fits(m.extra?.category)).map((m) => m.name),
    ...assets.filter((a) => !category || sameText(a.category, category)).map((a) => a.subcategory),
    current,
  ]);
}
