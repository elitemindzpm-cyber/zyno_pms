// server/lib/issue-place.ts
// Which property and unit a material issue belongs to, and the date it is booked on.

const clean = (v: unknown) => String(v ?? '').trim().toLowerCase();

/** The maintenance screens show a unit as "NA71 - NA71-22"; the last part is the unit itself. */
export function matchUnit<T extends { unit_ref?: string | null; unit_code?: string | null }>(units: T[], label: unknown): T | undefined {
  const names = [clean(label), clean(label).split(' - ').pop()!].filter(Boolean);
  return units.find((u) => names.includes(clean(u.unit_ref)) || names.includes(clean(u.unit_code)));
}

/** Ledger dimensions for an issue. An unknown or blank property stays with Head Office. */
export async function issuePlace(db: any, property: unknown, unitRef: unknown): Promise<{ property_id: string | null; unit_id: string | null }> {
  const title = String(property ?? '').trim();
  const found = title ? await db.properties.findFirst({ where: { OR: [{ title }, { property_code: title }] }, select: { id: true } }) : null;
  if (!found) return { property_id: null, unit_id: null };
  const units = await db.units.findMany({ where: { property_id: found.id }, select: { id: true, unit_ref: true, unit_code: true } });
  return { property_id: found.id, unit_id: matchUnit<any>(units, unitRef)?.id ?? null };
}

/** A work order's materials are booked on its date; one scheduled ahead is booked on the day they leave the store. */
export function issueDay(workOrderDate: unknown, today = new Date().toISOString().slice(0, 10)): string {
  const day = workOrderDate instanceof Date ? workOrderDate.toISOString().slice(0, 10) : String(workOrderDate ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day < today ? day : today;
}
