// server/services/workflows.ts
// Approval workflows. Purchase requests and orders are decided here, held documents in held-approvals.ts. While a workflow is active for a document
// type, a document of that type is approved only by the named users, one step after another.
import prisma, { txn } from '../lib/prisma';
import { HttpError } from '../lib/errors';
import { currentTenantId } from '../lib/tenant-context';
import { dbAllowed } from '../lib/db-policy';
import { isMissingTable } from '../lib/user-access';
import { cleanSteps, progress, DOCUMENT_TYPES, type Decision, type DocumentType, type PurchaseType, type WorkflowStep } from '../lib/approval-rules';

export type Claims = { sub: string; role: string; email?: string; full_name?: string };

const DOCUMENT: Record<PurchaseType, { table: 'proc_purchase_requests' | 'proc_purchase_orders'; label: string; open: string[] }> = {
  PURCHASE_REQUEST: { table: 'proc_purchase_requests', label: 'Purchase request', open: ['SUBMITTED', 'PENDING_APPROVAL'] },
  // Orders are approved straight from draft on the Purchase Orders screen.
  PURCHASE_ORDER: { table: 'proc_purchase_orders', label: 'Purchase order', open: ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL'] },
};
/** Roles that can open the Procurement approval inbox, so an approver can always reach the document. */
export const APPROVER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'PROP_MGR', 'HOST', 'FINANCE'];

export function documentType(value: unknown): DocumentType {
  const type = String(value ?? '').toUpperCase() as DocumentType;
  if (!DOCUMENT_TYPES.includes(type)) throw new HttpError(400, 'Unknown document type');
  return type;
}

const readSteps = (raw: string): WorkflowStep[] => JSON.parse(raw);
export const toDecision = (d: any): Decision => ({ step_id: d.step_id, decision: d.decision, amount: Number(d.amount) });

export async function activeWorkflow(type: DocumentType, client: any = prisma) {
  try {
    const row = await client.approval_workflows.findFirst({ where: { document_type: type, is_active: true } });
    return row ? { id: row.id as string, name: row.name as string, steps: readSteps(row.steps) } : null;
  } catch (e) {
    if (isMissingTable(e)) return null;   // migration not applied yet: no workflow can exist
    throw e;
  }
}

/** Sign-in users of this organisation. The users table is not filtered automatically, so the tenant is given here. */
export async function staffUsers() {
  const tenant_id = currentTenantId();
  if (!tenant_id) throw new HttpError(400, 'No organisation selected');
  const users = await prisma.users.findMany({
    where: { tenant_id },
    select: { id: true, email: true, role: true, profiles: { select: { full_name: true, role: true } } },
  });
  return users
    .map((u) => ({ id: u.id, email: u.email, role: u.profiles?.role || u.role || '', name: u.profiles?.full_name || u.email || 'User' }))
    .filter((u) => !['TENANT', 'GUEST', 'USER', ''].includes(u.role))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listWorkflows() {
  const rows = await prisma.approval_workflows.findMany({ orderBy: [{ document_type: 'asc' }, { created_at: 'asc' }] });
  return rows.map((r) => ({ id: r.id, name: r.name, document_type: r.document_type, is_active: r.is_active, steps: readSteps(r.steps) }));
}

export async function saveWorkflow(id: string | null, body: any, userId: string) {
  const name = String(body?.name ?? '').trim().slice(0, 200);
  if (!name) throw new HttpError(400, 'Give the workflow a name');
  const type = documentType(body?.document_type);
  const steps = cleanSteps(body?.steps);
  const eligible = new Set((await staffUsers()).filter((u) => APPROVER_ROLES.includes(u.role)).map((u) => u.id));
  for (const s of steps) {
    if (s.approver_ids.some((a) => !eligible.has(a))) {
      throw new HttpError(400, `${s.name}: an approver no longer exists or cannot open Procurement. Choose the approvers again.`);
    }
  }
  const is_active = body?.is_active === true;
  return txn(async (tx) => {
    if (id && !(await tx.approval_workflows.findFirst({ where: { id }, select: { id: true } }))) throw new HttpError(404, 'Workflow not found');
    // Only one workflow per document type can be in force.
    if (is_active) {
      await tx.approval_workflows.updateMany({
        where: { document_type: type, is_active: true, ...(id ? { id: { not: id } } : {}) }, data: { is_active: false },
      });
    }
    const data = { name, document_type: type, is_active, steps: JSON.stringify(steps), updated_by: userId, updated_at: new Date() };
    const row = id
      ? await tx.approval_workflows.update({ where: { id }, data })
      : await tx.approval_workflows.create({ data });
    return { id: row.id as string, name, document_type: type, is_active, steps };
  });
}

export async function deleteWorkflow(id: string) {
  const r = await prisma.approval_workflows.deleteMany({ where: { id } });
  if (!r.count) throw new HttpError(404, 'Workflow not found');
}

async function lockDocument(tx: any, type: PurchaseType, id: string) {
  const tenant = currentTenantId();
  // The row lock makes two approvals of one document wait for each other.
  const rows: any[] = type === 'PURCHASE_REQUEST'
    ? await tx.$queryRaw`SELECT id, doc_number, status, total_amount FROM proc_purchase_requests WHERE id = ${id} AND tenant_id = ${tenant} FOR UPDATE`
    : await tx.$queryRaw`SELECT id, doc_number, status, total_amount FROM proc_purchase_orders WHERE id = ${id} AND tenant_id = ${tenant} FOR UPDATE`;
  if (!rows.length) throw new HttpError(404, `${DOCUMENT[type].label} not found`);
  return { doc_number: String(rows[0].doc_number), status: String(rows[0].status), amount: Number(rows[0].total_amount ?? 0) };
}

export async function decide(type: PurchaseType, id: string, decision: 'APPROVED' | 'REJECTED', claims: Claims, comment?: unknown) {
  const def = DOCUMENT[type];
  const note = String(comment ?? '').trim().slice(0, 1000) || null;
  if (decision === 'REJECTED' && !note) throw new HttpError(400, 'Give a reason for the rejection');
  const names = new Map((await staffUsers()).map((u) => [u.id, u.name]));

  return txn(async (tx) => {
    const doc = await lockDocument(tx, type, id);
    if (!def.open.includes(doc.status)) {
      throw new HttpError(409, `${def.label} ${doc.doc_number} is ${doc.status.toLowerCase()} and cannot be ${decision.toLowerCase()} now`);
    }
    const wf = await activeWorkflow(type, tx);
    let status: string = decision;
    let waitingFor: string | null = null;

    if (!wf) {
      // Without a workflow the role decides, as before.
      if (!dbAllowed(claims.role, def.table, 'write')) throw new HttpError(403, 'Your role cannot approve this document');
    } else {
      const history = await tx.approval_decisions.findMany({
        where: { document_type: type, document_id: id, workflow_id: wf.id }, orderBy: { seq: 'asc' },
      });
      const now = progress(wf.steps, history.map(toDecision), doc.amount);
      // Every step is done already when an administrator removed the open step; any approver may then finish it.
      const mayDecide = now.next ? now.next.approver_ids : now.required.flatMap((s) => s.approver_ids);
      if (!mayDecide.includes(claims.sub)) {
        const who = [...new Set(mayDecide)].map((a) => names.get(a) ?? 'a removed user').join(' or ');
        throw new HttpError(403, `${def.label} ${doc.doc_number} is waiting for ${who}${now.next ? ` (${now.next.name})` : ''}`);
      }
      const step = now.next ?? now.required[now.required.length - 1];
      await tx.approval_decisions.create({
        data: {
          workflow_id: wf.id, document_type: type, document_id: id, step_id: step.id, step_name: step.name, decision,
          amount: doc.amount, decided_by: claims.sub, decided_by_name: names.get(claims.sub) ?? claims.full_name ?? claims.email ?? 'User', comment: note,
        },
      });
      if (decision === 'APPROVED') {
        const after = progress(wf.steps, [...history.map(toDecision), { step_id: step.id, decision, amount: doc.amount }], doc.amount);
        if (after.next) {
          status = 'SUBMITTED';
          waitingFor = after.next.approver_ids.map((a) => names.get(a) ?? 'a removed user').join(' or ');
        }
      }
    }

    const data: any = { status, updated_at: new Date() };
    if (type === 'PURCHASE_ORDER' && status === 'APPROVED') {
      // approved_by references employees, so it is filled only when the user has an employee record.
      const employee = await tx.employees.findFirst({ where: { user_id: claims.sub }, select: { id: true } });
      data.approved_by = employee?.id ?? null;
      data.approved_at = new Date();
    }
    await tx[def.table].update({ where: { id }, data });
    return { doc_number: doc.doc_number, status, waiting_for: waitingFor };
  });
}

/** Approval state of every open document of one type, for the lists and the inbox. */
export async function approvalState(type: PurchaseType, claims: Claims) {
  const wf = await activeWorkflow(type);
  if (!wf) return { workflow: null, documents: {} };
  const def = DOCUMENT[type];
  const docs: any[] = await (prisma as any)[def.table].findMany({ where: { status: { in: def.open } }, select: { id: true, total_amount: true } });
  const ids = docs.map((d) => d.id as string);
  const [history, users] = await Promise.all([
    ids.length
      ? prisma.approval_decisions.findMany({ where: { document_type: type, workflow_id: wf.id, document_id: { in: ids } }, orderBy: { seq: 'asc' } })
      : Promise.resolve([]),
    staffUsers(),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const byDoc = new Map<string, Decision[]>();
  for (const h of history) byDoc.set(h.document_id, [...(byDoc.get(h.document_id) ?? []), toDecision(h)]);
  const documents: Record<string, { step: number; steps: number; step_name: string; waiting_for: string; can_decide: boolean }> = {};
  for (const d of docs) {
    const now = progress(wf.steps, byDoc.get(d.id) ?? [], Number(d.total_amount ?? 0));
    const who = now.next ? now.next.approver_ids : [...new Set(now.required.flatMap((s) => s.approver_ids))];
    documents[d.id] = {
      step: now.position, steps: now.required.length, step_name: now.next?.name ?? 'Final confirmation',
      waiting_for: who.map((a) => names.get(a) ?? 'a removed user').join(' or '), can_decide: who.includes(claims.sub),
    };
  }
  return { workflow: { id: wf.id, name: wf.name }, documents };
}

export async function approvalHistory(type: DocumentType, id: string) {
  const rows = await prisma.approval_decisions.findMany({ where: { document_type: type, document_id: id }, orderBy: { seq: 'asc' } });
  return rows.map((r) => ({
    step_name: r.step_name, decision: r.decision, by: r.decided_by_name, comment: r.comment, at: r.decided_at, amount: Number(r.amount),
  }));
}
