// server/lib/approval-rules.ts
// The rules of an approval workflow, without any database access so they can be tested directly.
import { randomUUID } from 'node:crypto';
import { HttpError } from './errors';

/** Purchase documents are rows with a status. The held types wait in approval_held until the last approval. */
export const PURCHASE_TYPES = ['PURCHASE_REQUEST', 'PURCHASE_ORDER'] as const;
export const HELD_TYPES = ['SUPPLIER_INVOICE', 'SUPPLIER_PAYMENT', 'LEASE'] as const;
export const DOCUMENT_TYPES = [...PURCHASE_TYPES, ...HELD_TYPES] as const;
export type PurchaseType = (typeof PURCHASE_TYPES)[number];
export type HeldType = (typeof HELD_TYPES)[number];
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const isHeldType = (t: DocumentType): t is HeldType => (HELD_TYPES as readonly string[]).includes(t);

/** Any one of the approvers completes the step. The step is skipped when the amount is below min_amount. */
export interface WorkflowStep { id: string; name: string; approver_ids: string[]; min_amount: number }
export interface Decision { step_id: string; decision: string; amount: number }

const MAX_STEPS = 10;

/** Checks and cleans the steps an administrator sends. Existing step ids are kept so approvals in progress still count. */
export function cleanSteps(input: unknown): WorkflowStep[] {
  if (!Array.isArray(input) || input.length === 0) throw new HttpError(400, 'Add at least one approval step');
  if (input.length > MAX_STEPS) throw new HttpError(400, `A workflow can have at most ${MAX_STEPS} steps`);
  const seen = new Set<string>();
  const steps = input.map((raw: any, i) => {
    const label = `Step ${i + 1}`;
    const name = String(raw?.name ?? '').trim().slice(0, 100) || label;
    const approvers = Array.isArray(raw?.approver_ids) ? [...new Set<string>(raw.approver_ids.map(String).filter(Boolean))] : [];
    if (!approvers.length) throw new HttpError(400, `${label}: choose at least one approver`);
    const min = Number(raw?.min_amount ?? 0);
    if (!Number.isFinite(min) || min < 0) throw new HttpError(400, `${label}: the minimum amount must be zero or more`);
    let id = typeof raw?.id === 'string' && /^[0-9a-f-]{36}$/i.test(raw.id) ? raw.id : randomUUID();
    if (seen.has(id)) id = randomUUID();
    seen.add(id);
    return { id, name, approver_ids: approvers, min_amount: min };
  });
  // Otherwise a small document would need nobody and could never be approved by anyone in particular.
  if (!steps.some((s) => s.min_amount === 0)) {
    throw new HttpError(400, 'At least one step must have a minimum amount of 0, so that every document has an approver');
  }
  return steps;
}

/**
 * Where a document stands. Only approvals given since the last rejection, and for the current amount, count:
 * changing the amount after someone approved it starts the approval again.
 */
export function progress(steps: WorkflowStep[], decisions: Decision[], amount: number) {
  const required = steps.filter((s) => amount >= s.min_amount);
  const lastReject = decisions.map((d) => d.decision).lastIndexOf('REJECTED');
  const done = new Set(
    decisions.slice(lastReject + 1)
      .filter((d) => d.decision === 'APPROVED' && Math.abs(d.amount - amount) < 0.005)
      .map((d) => d.step_id),
  );
  const next = required.find((s) => !done.has(s.id)) ?? null;
  return { required, next, position: next ? required.indexOf(next) + 1 : required.length, remaining: required.filter((s) => !done.has(s.id)).length };
}

const TABLE_TYPE: Record<string, PurchaseType> = {
  proc_purchase_requests: 'PURCHASE_REQUEST',
  proc_purchase_orders: 'PURCHASE_ORDER',
};
const BEFORE_APPROVAL = new Set(['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'REJECTED', 'CANCELLED']);

/**
 * The document type a generic write would approve, or null. Used to stop the workflow being bypassed.
 * It also looks inside nested writes, such as an order changed through the record of its vendor.
 */
export function approvesDocument(table: string, data: unknown): PurchaseType | null {
  const walk = (node: any, type: PurchaseType | null): PurchaseType | null => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = walk(n, type);
        if (hit) return hit;
      }
      return null;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'status' && type) {
        const status = (value as any)?.set ?? value;
        if (status !== undefined && status !== null && !BEFORE_APPROVAL.has(String(status).toUpperCase())) return type;
      }
      // Prisma wraps nested rows in update/create/data and so on; those keep the type of the row around them.
      const wrapper = /^(create|update|updateMany|upsert|connectOrCreate|createMany|data)$/.test(key);
      const hit = walk(value, TABLE_TYPE[key] ?? (wrapper ? type : null));
      if (hit) return hit;
    }
    return null;
  };
  return walk(data, TABLE_TYPE[table] ?? null);
}
