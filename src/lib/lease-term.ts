/**
 * The rent on a lease is for its whole term, so monthly rent = rental_amount / months in the term and
 * rental_amount = monthly rent x months. Every screen uses these helpers so a 6-month lease is never
 * treated as a 12-month one.
 */
export function leaseTermMonths(start?: unknown, end?: unknown, explicit?: unknown): number {
  const e = Number(explicit);
  if (Number.isFinite(e) && e > 0) return Math.round(e);
  const a = new Date(String(start ?? "")), b = new Date(String(end ?? ""));
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 12;
  return Math.max(1, Math.round((b.getTime() - a.getTime() + 86400000) / (30.4375 * 86400000)));
}

export const monthlyFromTotal = (total: number, months: number) => (total > 0 && months > 0 ? Math.round((total / months) * 100) / 100 : 0);
