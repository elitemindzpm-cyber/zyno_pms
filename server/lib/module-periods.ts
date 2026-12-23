// server/lib/module-periods.ts
// Department-wise period closing. Each department (Leasing, Procurement, Finance, HR) closes its own months. Finance uses
// fin_posting_periods, which every ledger posting already checks; the other three use module_period_locks, where a month
// with no row is open.
import prisma from './prisma';
import { HttpError } from './errors';

export const PERIOD_MODULES = ['LEASING', 'PROCUREMENT', 'FINANCE', 'HR'] as const;
export type PeriodModule = (typeof PERIOD_MODULES)[number];
export const MODULE_LABEL: Record<PeriodModule, string> = { LEASING: 'Leasing', PROCUREMENT: 'Procurement', FINANCE: 'Finance', HR: 'HR' };

/** The document date that decides which month a record belongs to. */
type Dated = { module: PeriodModule; date: string; /** Only the date itself is protected: the record lives on after its first month. */ longLived?: boolean };
export const DATED_TABLES: Record<string, Dated> = {
  leases: { module: 'LEASING', date: 'commencement_date', longLived: true },
  reservations: { module: 'LEASING', date: 'expected_start_date', longLived: true },
  proc_purchase_requests: { module: 'PROCUREMENT', date: 'request_date' },
  proc_purchase_orders: { module: 'PROCUREMENT', date: 'po_date' },
  proc_goods_receipts: { module: 'PROCUREMENT', date: 'grn_date' },
  proc_shipments: { module: 'PROCUREMENT', date: 'shipment_date' },
  proc_ap_invoices: { module: 'PROCUREMENT', date: 'invoice_date' },
  material_usage: { module: 'PROCUREMENT', date: 'created_at' },
  hrms_attendance_daily: { module: 'HR', date: 'attendance_date' },
  hrms_attendance_regularizations: { module: 'HR', date: 'attendance_date' },
  hrms_leave_applications: { module: 'HR', date: 'start_date' },
  hrms_expense_claims: { module: 'HR', date: 'expense_date' },
  hrms_overtime_requests: { module: 'HR', date: 'overtime_date' },
  hrms_employee_fines: { module: 'HR', date: 'incident_date' },
  hrms_employee_loans: { module: 'HR', date: 'disbursed_date' },
};

// Moving a document along (approving, receiving, paying) is not a change to the closed month's figures.
const WORKFLOW_FIELD = /^(id|remarks|updated_at|amount_paid|\w*status|(reviewed|reviewer|approved|rejected|rejection|reimbursed|paid)_\w+|payment_(method|reference|date))$/;

export function isWorkflowOnly(data: Record<string, unknown>): boolean {
  return Object.keys(data).every((k) => data[k] === undefined || WORKFLOW_FIELD.test(k));
}

export function yearMonth(value: unknown): { year: number; month: number } | null {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/** The table may not exist until its migration is applied: nothing is closed then. */
export const isMissingTable = (e: any) => e?.code === 'P2021' || e?.code === 'P2022';

export async function assertModulePeriodOpen(module: Exclude<PeriodModule, 'FINANCE'>, date: unknown, db: any = prisma): Promise<void> {
  const ym = yearMonth(date);
  if (!ym || !db.module_period_locks) return;
  let lock: { status: string } | null = null;
  try {
    lock = await db.module_period_locks.findFirst({ where: { module, ...ym }, select: { status: true } });
  } catch (e) {
    if (!isMissingTable(e)) throw e;
  }
  if (lock && lock.status !== 'Open') {
    throw new HttpError(403, `${MODULE_LABEL[module]} is closed for ${ym.year}-${String(ym.month).padStart(2, '0')}. A super admin or the ${MODULE_LABEL[module]} department head must reopen it first.`);
  }
}

export async function assertInsertAllowed(table: string, rows: any): Promise<void> {
  const t = DATED_TABLES[table];
  if (!t || t.module === 'FINANCE') return;
  for (const row of Array.isArray(rows) ? rows : [rows]) if (row) await assertModulePeriodOpen(t.module, row[t.date] ?? (t.date === 'created_at' ? new Date() : null));
}

/** Changing or deleting documents: neither the month they are in nor the month they move to may be closed. */
export async function assertChangeAllowed(table: string, model: any, where: any, data: Record<string, any> | null): Promise<void> {
  const t = DATED_TABLES[table];
  if (!t || t.module === 'FINANCE') return;
  const movesDate = Boolean(data && data[t.date] !== undefined);
  if (data && !movesDate && (t.longLived || isWorkflowOnly(data))) return;
  const rows: any[] = await model.findMany({ where, select: { [t.date]: true } });
  const next = movesDate ? yearMonth(data![t.date]) : null;
  const months = new Map<string, Date>();
  for (const r of rows) {
    const cur = yearMonth(r[t.date]);
    const same = cur && next && cur.year === next.year && cur.month === next.month;
    // Saving a long-lived record with its date unchanged is not a backdated entry.
    if (t.longLived && data && same) continue;
    if (data && same && isWorkflowOnly({ ...data, [t.date]: undefined })) continue;
    if (cur) months.set(`${cur.year}-${cur.month}`, r[t.date]);
    if (next && !same) months.set(`${next.year}-${next.month}`, data![t.date]);
  }
  for (const d of months.values()) await assertModulePeriodOpen(t.module, d);
}
