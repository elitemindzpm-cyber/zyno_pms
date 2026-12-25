// Closing a lease in the database, the same way from every check-out screen.
import { db } from "@/lib/db";
import { leaseDbKeys } from "@/lib/lease-refs";

/** The saved row of an on-screen lease, or null when it is not in the database. Throws when the server fails. */
export async function findLeaseRow(lease: any): Promise<{ id: string; customer_id: string | null; property_id: string | null; unit_id: string | null } | null> {
  for (const key of leaseDbKeys(lease)) {
    const { data, error } = await db.from("leases").select("id, customer_id, property_id, unit_id").eq(key.column, key.value).limit(1);
    if (error) throw new Error(error.message || "the lease could not be read");
    const row = (data as any[] | null)?.[0];
    if (row?.id) return row;
  }
  return null;
}

/** Marks the lease CLOSED and saves the move-out date. Returns null when saved, otherwise the reason it was not. */
export async function closeLeaseInDb(lease: any, vacateDate?: string): Promise<string | null> {
  const vacated = /^\d{4}-\d{2}-\d{2}/.test(String(vacateDate || "")) ? String(vacateDate).slice(0, 10) : undefined;
  const stamp: Record<string, unknown> = {
    lease_status: "CLOSED",
    updated_at: new Date().toISOString(),
    ...(vacated ? { actual_vacate_date: vacated } : {}),
  };
  try {
    const row = await findLeaseRow(lease);
    if (!row) return "lease not found";
    const { error } = await db.from("leases").update(stamp as any).eq("id", row.id);
    return error ? error.message || "the lease could not be saved" : null;
  } catch (e: any) {
    return e?.message || "the server did not answer";
  }
}
