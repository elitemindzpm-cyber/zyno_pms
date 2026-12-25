// How records point at a lease. No database access here.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * How to find an on-screen lease in the leases table, most exact first. On screen `id` is the lease NUMBER (LS-2026-021)
 * and `reservationId` is the database id. Looking the number up in the id column found nothing, so the check-out
 * released the unit while its lease stayed active and kept being billed.
 */
export function leaseDbKeys(lease: any): Array<{ column: "id" | "lease_number"; value: string }> {
  const text = (v: unknown) => String(v ?? "").trim();
  const keys: Array<{ column: "id" | "lease_number"; value: string }> = [];
  for (const v of [lease?.reservationId, lease?.id].map(text)) {
    if (UUID.test(v) && !keys.some((k) => k.value === v)) keys.push({ column: "id", value: v });
  }
  for (const v of [lease?.id, lease?.contractNumber, lease?.lease_number].map(text)) {
    if (v && !UUID.test(v) && !keys.some((k) => k.value === v)) keys.push({ column: "lease_number", value: v });
  }
  // A lease created a moment ago still has its on-screen id (l434) until the page reloads; it was saved as LS-L434.
  const own = text(lease?.id);
  if (/^l\d+$/i.test(own)) keys.push({ column: "lease_number", value: `LS-${own.toUpperCase()}` });
  return keys;
}

/**
 * Keeps only the register rows of the same lease as the cheque being processed. Tenants use the same cheque numbers, and
 * two of them can also share the amount and date: without this, clearing one tenant's cheque marked the other's Cleared
 * with no ledger entry.
 */
export function sameLeaseRows<T extends { lease_id?: unknown }>(rows: T[], leaseRefs: unknown[]): T[] {
  const text = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const refs = new Set(leaseRefs.map(text).filter(Boolean));
  if (!refs.size) return new Set(rows.map((r) => text(r.lease_id))).size <= 1 ? rows : [];
  return rows.filter((r) => refs.has(text(r.lease_id)));
}
