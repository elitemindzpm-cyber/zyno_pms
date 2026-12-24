// server/lib/procurement-qty.ts
// Quantity rules for the purchase cycle (request -> order -> shipment -> receipt). Pure functions, no database.

/** Quantities are stored as decimal(18,4); rounding here stops 0.1 + 0.2 style leftovers from keeping a document open. */
export const qty = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0;
};

/** What the supplier still owes on an order line. Rejected goods are still owed, so only accepted goods count. */
export const outstandingQty = (ordered: unknown, accepted: unknown): number => Math.max(0, qty(qty(ordered) - qty(accepted)));

/** How much more may be dispatched: what is still owed, less what is already on the way. */
export const shippableQty = (ordered: unknown, accepted: unknown, inTransit: unknown): number =>
  Math.max(0, qty(outstandingQty(ordered, accepted) - qty(inTransit)));

/** Error text when a delivery cannot be received, or null when it can. */
export function receiptError(name: string, outstanding: number, accepted: number, rejected: number): string | null {
  if (accepted < 0 || rejected < 0) return `${name}: quantities cannot be negative`;
  if (qty(accepted + rejected) > outstanding) {
    return `${name}: ${qty(accepted + rejected)} delivered is more than the ${outstanding} still outstanding`;
  }
  return null;
}

/** Item types on screen (asset, maintenance_spare, ...) mapped to the three the order and request tables accept. */
export function lineItemType(itemType: unknown, budgetType?: unknown): 'CAPEX' | 'OPEX' | 'INVENTORY' {
  const t = String(itemType || '').toLowerCase();
  if (t === 'capex' || t === 'asset') return 'CAPEX';
  if (t === 'inventory' || t === 'maintenance_spare' || t === 'consumable') return 'INVENTORY';
  if (t === 'opex' || t === 'service') return 'OPEX';
  return String(budgetType || '').toUpperCase() === 'CAPEX' ? 'CAPEX' : 'OPEX';
}

/** Items stored on a request: a JSON array on the "[LINES_JSON]:" row of its remarks. */
export function requestLines(remarks: unknown): any[] {
  const text = String(remarks || '');
  const at = text.indexOf('[LINES_JSON]:');
  if (at < 0) return [];
  try {
    const parsed = JSON.parse(text.slice(at + '[LINES_JSON]:'.length).trim().split('\n')[0]);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

/** A warehouse / store is not a property, so it has no property id; the line remarks name it. */
export const STORE_PREFIX = 'Store: ';
export const storeRemark = (store: unknown): string | null => {
  const s = String(store || '').replace(/\s+/g, ' ').trim();
  return s ? `${STORE_PREFIX}${s}` : null;
};

export interface ShipmentLine { po_line_id: string; line_no: number; item_code: string | null; item_name: string; uom: string; quantity: number }

/** Items on a shipment, kept with its other details in the remarks JSON. */
export function shipmentLines(remarks: unknown): ShipmentLine[] {
  try {
    const parsed = JSON.parse(String(remarks || ''));
    return Array.isArray(parsed?.lines) ? parsed.lines : [];
  } catch { return []; }
}
