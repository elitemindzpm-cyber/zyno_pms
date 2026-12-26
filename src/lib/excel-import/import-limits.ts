import type { ImportBatch, ImportModule } from './types';

const DEFAULT_MAX_ROWS = 5000;
const MAX_ROWS: Partial<Record<ImportModule, number>> = { asset: 20000 };

/** Most rows one uploaded file may hold for this kind of record. */
export const maxImportRows = (module: ImportModule): number => MAX_ROWS[module] ?? DEFAULT_MAX_ROWS;

// Import history is one shared value the server caps at 10 MB, and every user loads it at sign-in.
const HISTORY_BATCHES = 50;
const HISTORY_FULL_ROWS = 1000;
const HISTORY_PROBLEM_ROWS = 500;
const HISTORY_MAX_CHARS = 2_000_000;

/** The copy of a batch kept in history. The original is never changed. */
export function batchForHistory(batch: ImportBatch): ImportBatch {
  const records = batch.records ?? [];
  if (records.length > HISTORY_FULL_ROWS) return problemRowsOnly(batch);
  // The row as uploaded is enough; the converted copy repeats it.
  return { ...batch, records: records.map((r) => (r.rawRowData ? { ...r, normalizedData: {}, originalDbData: undefined } : r)) };
}

/** Totals plus only the rows that had a problem. */
function problemRowsOnly(batch: ImportBatch): ImportBatch {
  const records = (batch.records ?? [])
    .filter((r) => r.errors?.length > 0 || r.status === 'BLOCKED')
    .slice(0, HISTORY_PROBLEM_ROWS)
    .map((r) => ({ ...r, normalizedData: {}, originalDbData: undefined }));
  return { ...batch, records, recordsTrimmed: true };
}

/** Newest first. Every batch keeps its totals; when the list is too big, the oldest batches lose their row details first. */
export function fitHistory(batches: ImportBatch[], maxChars = HISTORY_MAX_CHARS): ImportBatch[] {
  const kept = batches.slice(0, HISTORY_BATCHES).map(batchForHistory);
  const sizes = kept.map((b) => JSON.stringify(b).length);
  let total = sizes.reduce((sum, n) => sum + n, 0);
  for (const shrink of [problemRowsOnly, (b: ImportBatch) => ({ ...b, records: [], recordsTrimmed: true })]) {
    for (let i = kept.length - 1; i >= 0 && total > maxChars; i--) {
      kept[i] = shrink(kept[i]);
      const size = JSON.stringify(kept[i]).length;
      total += size - sizes[i];
      sizes[i] = size;
    }
  }
  return kept;
}

export function inChunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Runs the job for every item, at most `limit` at a time. */
export async function forEachLimited<T>(items: T[], limit: number, job: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await job(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
}

/** The row whose code is the given text; failing that, the only row whose code contains it. */
export function matchByCode<T extends Record<string, any>>(rows: T[], field: string, text: string): T | undefined {
  const want = text.trim().toLowerCase();
  if (!want) return undefined;
  const code = (r: T) => String(r[field] ?? '').trim().toLowerCase();
  const exact = rows.find((r) => code(r) === want);
  if (exact) return exact;
  const partial = rows.filter((r) => code(r).includes(want));
  return partial.length === 1 ? partial[0] : undefined;
}
