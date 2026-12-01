import { db } from "@/lib/db";

/**
 * Insert a row into fin_vouchers unless a voucher with the same voucher_number already exists.
 *
 * voucher_number is UNIQUE, and several flows (PDC receipt, lease collection, finance store) can post the
 * same voucher. A blind insert returns 409 Conflict; callers that then add ledger lines on success must not
 * add them a second time. On a duplicate this returns { data: null, error: { code: 'DUPLICATE_VOUCHER' } }
 * without calling the API insert, so `.then(({ error }) => if (!error) add lines)` stays correct.
 */
export async function insertVoucherOnce(row: Record<string, any>): Promise<{ data: any; error: any }> {
  const voucherNumber = row?.voucher_number;
  if (voucherNumber) {
    try {
      const { data: existing } = await db
        .from("fin_vouchers")
        .select("id")
        .eq("voucher_number", String(voucherNumber))
        .maybeSingle();
      if (existing?.id) {
        return { data: null, error: { code: "DUPLICATE_VOUCHER", message: `Voucher ${voucherNumber} already exists` } };
      }
    } catch {
      // fall through to the insert; the unique constraint still protects against duplicates
    }
  }
  const { data, error } = await db.from("fin_vouchers").insert(row).select("id").single();
  return { data, error };
}

/**
 * Saves a voucher and its ledger lines as one unit. If the lines cannot be saved, the header is removed again so the
 * ledger never holds a voucher without lines (that is how a deposit ended up on a statement but not in the Trial
 * Balance). The caller should only treat the voucher as posted when `ok` is true.
 */
export async function postVoucherWithLines(
  header: Record<string, any>,
  lines: Record<string, any>[],
): Promise<{ ok: boolean; id?: string; error?: any }> {
  const { data, error } = await insertVoucherOnce(header);
  if (error?.code === "DUPLICATE_VOUCHER") return { ok: true }; // already posted by another flow
  if (error || !data?.id) return { ok: false, error: error || { message: "no voucher id returned" } };
  const res: any = await db.from("fin_voucher_lines").insert(lines.map((l) => ({ ...l, voucher_id: data.id })));
  if (res?.error) {
    try { await db.from("fin_vouchers").delete().eq("id", data.id); } catch { /* the failure is reported below */ }
    return { ok: false, id: data.id, error: res.error };
  }
  return { ok: true, id: data.id };
}
