// server/lib/read-access.ts
// What a user limited by an administrator (see user-access.ts) may READ. Users without a limit are not affected.
//
// Many screens share tables: every page loads vouchers, leases and customers in the background, so those stay
// readable for anybody who works in one of the modules that use them. Data no page of the user needs is refused.
import { Prisma } from '@prisma/client';
import prisma from './prisma';
import type { Area } from './user-access';

const WORK: Area[] = ['portfolio', 'leasing', 'finance', 'assets', 'procurement', 'vendors', 'maintenance', 'config'];
const PAY: Area[] = ['hrms', 'finance'];
const PURCHASING: Area[] = ['procurement', 'vendors', 'maintenance', 'finance', 'assets'];

const TABLE_READERS: [RegExp, Area[]][] = [
  [/^(fin_payroll_|hrms_payroll_cycles)/, PAY],
  [/^hrms_/, PAY],                                   // self-service users read their own rows, see readPlan
  [/^vendor_bank_details$/, ['procurement', 'vendors', 'maintenance', 'finance']],
  [/^(fin_bank_reconciliations|fin_bank_clearances|fin_bank_recon_records|fin_recon_statements)$/, ['finance']],
  [/^(proc_|procurement_)/, PURCHASING],
  [/^(fin_|erp_|coa_|journal_entries)/, WORK],
  [/^(leases|customers|reservations|lease_|key_handovers|inspection_reports|rent_schedules|receipts|payments)/, WORK],
];
const ROUTE_READERS: [RegExp, Area[]][] = [
  [/^\/api\/hrms(\/|$)/, PAY],
  [/^\/api\/accounting\/payroll-runs(\/|$)/, PAY],
  [/^\/api\/accounting\/(bank-reconciliations|bank-clearances|recon-statements|bank-rec)(\/|$)/, ['finance']],
  [/^\/api\/procurement(\/|$)/, PURCHASING],
  [/^\/api\/(accounting|finance|leases|customers|reservations)(\/|$)/, WORK],
];

const may = (mine: Set<Area>, readers: Area[] | undefined) => !readers || readers.some((a) => mine.has(a));

export function mayReadRoute(mine: Set<Area>, rawPath: string): boolean {
  let path = rawPath;
  try { path = decodeURIComponent(rawPath); } catch { /* malformed: compared as sent */ }
  path = path.toLowerCase();
  return may(mine, ROUTE_READERS.find(([re]) => re.test(path))?.[1]);
}

const MODELS = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const hasField = (model: string, field: string) => !!MODELS.get(model)?.fields.some((f) => f.name === field);

/** The models a query reaches: its own table and every relation it includes. */
export function modelsReached(model: string, include: any): string[] {
  const out = [model];
  const spec = include && typeof include === 'object' ? include : {};
  for (const [name, value] of Object.entries(spec)) {
    const relation = MODELS.get(model)?.fields.find((f) => f.name === name && f.kind === 'object');
    if (relation) out.push(...modelsReached(relation.type, (value as any)?.include ?? (value as any)?.select));
  }
  return out;
}

export type ReadPlan = { allowed: boolean; ownRowsOnly: boolean };

/** Whether the areas of a limited user allow reading a table, and whether only the user's own rows are given. */
export function readPlan(mine: Set<Area>, model: string, include: any): ReadPlan {
  let ownRowsOnly = false;
  for (const [i, m] of modelsReached(model, include).entries()) {
    if (may(mine, TABLE_READERS.find(([re]) => re.test(m))?.[1])) continue;
    // Self-service: lists such as leave types are for everybody; rows about a person only for that person.
    if (mine.has('ess') && m.startsWith('hrms_') && m !== 'hrms_payroll_cycles') {
      if (!hasField(m, 'employee_id')) continue;
      if (i === 0) { ownRowsOnly = true; continue; }
      if (ownRowsOnly) continue;
    }
    return { allowed: false, ownRowsOnly: false };
  }
  return { allowed: true, ownRowsOnly };
}

const PRIVATE_EMPLOYEE_FIELDS = [
  'basic_salary', 'hra', 'tra', 'other_allowances', 'total_salary', 'bank_name', 'iban', 'bank_account_holder', 'bank_account_type', 'qid_passport_no',
];
export const seesPay = (mine: Set<Area>) => PAY.some((a) => mine.has(a));

/** Conditions on private fields would let a user find a salary by trial, so they are refused with the fields. */
export function asksPrivateField(model: string, where: unknown, orderBy: unknown): boolean {
  const text = JSON.stringify([where ?? null, orderBy ?? null]);
  return (model === 'employees' || /"employees"\s*:/.test(text)) && PRIVATE_EMPLOYEE_FIELDS.some((f) => text.includes(`"${f}"`));
}

/** Blanks pay, bank and ID details on employee records, wherever they appear in the result. */
export function hidePrivateFields(model: string, data: any): any {
  const walk = (node: any, isEmployee: boolean): any => {
    if (Array.isArray(node)) return node.map((n) => walk(n, isEmployee));
    if (!node || typeof node !== 'object' || node instanceof Date || typeof node.toFixed === 'function') return node;
    const out: any = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = isEmployee && PRIVATE_EMPLOYEE_FIELDS.includes(k) ? null : walk(v, k === 'employees' || k === 'employee');
    }
    return out;
  };
  return walk(data, model === 'employees');
}

export async function ownEmployeeIds(claims: { sub: string; email?: string }): Promise<string[]> {
  const rows = await prisma.employees.findMany({
    where: { OR: [{ user_id: claims.sub }, ...(claims.email ? [{ email: claims.email }, { official_email: claims.email }] : [])] }, select: { id: true },
  });
  return rows.map((r) => r.id);
}
