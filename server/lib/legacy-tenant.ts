// server/lib/legacy-tenant.ts
// tenant_id is the SaaS organisation. customer_id is the renter. Older client code still sends and expects
// the renter under the name `tenant_id` on the finance/maintenance tables below. This adapter lives at the
// /api/db boundary only: it maps the client's legacy `tenant_id` (renter) to `customer_id` on the way in, and
// mirrors `customer_id` into `tenant_id` in the JSON it sends back. The database and everything behind the
// proxy use the clean names; the org tenant_id is never exposed to or writable by these requests.
import type { Request, Response, NextFunction } from 'express';

export const RENTER_ALIAS_MODELS = new Set([
  'fin_deposits', 'fin_pdc_register', 'maintenance_tickets', 'fin_legal_receivables', 'fin_payment_allocations',
  'fin_accounting_events', 'fin_accounting_event_lines', 'payments', 'fin_voucher_lines', 'fin_transaction_receipts',
]);

function renameWhere(w: any): any {
  if (Array.isArray(w)) return w.map(renameWhere);
  if (!w || typeof w !== 'object') return w;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(w)) {
    if (k === 'tenant_id') { if (!('customer_id' in w)) out.customer_id = v; continue; }
    out[k] = k === 'AND' || k === 'OR' || k === 'NOT' ? renameWhere(v) : v;
  }
  return out;
}

function renameData(d: any): any {
  if (Array.isArray(d)) return d.map(renameData);
  if (!d || typeof d !== 'object') return d;
  const { tenant_id, ...rest } = d;
  if (tenant_id !== undefined && (rest.customer_id === undefined || rest.customer_id === null || rest.customer_id === '')) {
    rest.customer_id = tenant_id;
  }
  return rest;
}

function aliasOut(v: any): any {
  if (Array.isArray(v)) return v.map(aliasOut);
  if (v && typeof v === 'object' && !(v instanceof Date) && 'customer_id' in v) return { ...v, tenant_id: v.customer_id };
  return v;
}

/** Mount on the /api/db router. `resolve` maps a URL table name (or alias) to its Prisma model name. */
export function legacyTenantAdapter(resolve: (table: string) => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const [table, op] = req.path.split('/').filter(Boolean);
    if (!table || table === 'rpc' || !op || !RENTER_ALIAS_MODELS.has(resolve(table))) return next();
    const b = (req.body ||= {});
    if (b.where) b.where = renameWhere(b.where);
    if (b.data) b.data = renameData(b.data);
    if (typeof b.onConflict === 'string') b.onConflict = b.onConflict.split(',').map((k: string) => (k.trim() === 'tenant_id' ? 'customer_id' : k.trim())).join(',');
    const original = res.json.bind(res);
    res.json = ((body?: any) => original(body && typeof body === 'object' && 'data' in body ? { ...body, data: aliasOut(body.data) } : body)) as typeof res.json;
    next();
  };
}
