// server/services/held-approvals.ts
// Supplier invoices, supplier payments and new leases wait here while an approval workflow is active for them.
// Nothing reaches the ledger or the lease register until the last approver confirms the ledger date.
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import prisma, { txn } from '../lib/prisma';
import { HttpError } from '../lib/errors';
import { dbAllowed } from '../lib/db-policy';
import { postManualVoucher } from '../lib/finance-rpc';
import { runApproval, TrialPassed, type ApprovalRun } from '../lib/approval-run';
import { currentUser } from '../lib/tenant-context';
import { progress, type HeldType } from '../lib/approval-rules';
import { activeWorkflow, staffUsers, toDecision, type Claims } from './workflows';
import type { Area } from '../lib/user-access';

export const HELD_LABEL: Record<HeldType, string> = {
  SUPPLIER_INVOICE: 'Supplier invoice', SUPPLIER_PAYMENT: 'Supplier payment', LEASE: 'Lease',
};
const WRITE_TABLE: Record<HeldType, string> = { SUPPLIER_INVOICE: 'fin_vouchers', SUPPLIER_PAYMENT: 'fin_vouchers', LEASE: 'leases' };
const AREAS: Record<HeldType, Area[]> = {
  SUPPLIER_INVOICE: ['finance', 'procurement', 'vendors', 'maintenance'], SUPPLIER_PAYMENT: ['finance', 'procurement', 'vendors', 'maintenance'],
  LEASE: ['leasing', 'portfolio', 'finance'],
};
/** Whether the role, and the user's own access when it is limited, cover this kind of document. */
const covers = (type: HeldType, role: string, areas?: Set<Area>) => dbAllowed(role, WRITE_TABLE[type], 'write') && (!areas || AREAS[type].some((a) => areas.has(a)));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const day = (v: unknown) => (DATE.test(String(v ?? '').slice(0, 10)) ? String(v).slice(0, 10) : '');
const today = () => new Date().toISOString().slice(0, 10);

type Payload = { kind: string; body: any; params?: any; creator: { sub: string; role: string } };
/** How a stored request is carried out, and where its ledger date is kept. */
interface Kind { execute: (p: Payload) => Promise<any>; setDate: (body: any, date: string) => void; after?: (tx: any, p: Payload, date: string, result: any) => Promise<void> }
const KINDS: Record<string, Kind> = {};
export const registerHeldKind = (name: string, kind: Kind) => { KINDS[name] = kind; };

/** Runs an Express handler without a browser and turns its answer back into a value or an error. */
const callHandler = (handler: (req: Request, res: Response) => Promise<any>) => (p: Payload) => new Promise<any>((resolve, reject) => {
  let status = 200;
  const res: any = {
    status(code: number) { status = code; return res; },
    json(value: any) {
      if (status >= 299) reject(status === 299 ? new TrialPassed() : new HttpError(status, value?.error || 'The entry was refused'));
      else resolve(value);
      return res;
    },
  };
  handler({ body: structuredClone(p.body), params: p.params ?? {}, query: {}, headers: {}, user: p.creator } as any, res).catch(reject);
});

/** Checks the entry with a trial that is rolled back. Returns the amount it would post. */
async function trial(p: Payload): Promise<number | undefined> {
  const run: ApprovalRun = { trial: true };
  try {
    await runApproval(run, () => KINDS[p.kind].execute(p));
  } catch (e) {
    if (e instanceof TrialPassed) return run.amount;
    throw e;
  }
  throw new HttpError(500, 'The entry could not be checked');
}

export interface HeldInput { type: HeldType; kind: string; body: any; params?: any; docNumber: string; party: string; description?: string; amount?: number; date: string; claims: Claims; uniqueKey?: string }

export async function holdForApproval(h: HeldInput) {
  const payload: Payload = { kind: h.kind, body: h.body, params: h.params, creator: { sub: h.claims.sub, role: h.claims.role } };
  const posted = await trial(payload);
  const amount = Math.round(Number(h.amount ?? posted ?? 0) * 100) / 100;
  if (h.kind === 'invoice-pay' && payload.body.amount === undefined) payload.body.amount = amount;   // the balance approved is the balance paid
  const text = JSON.stringify(payload, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  const key = h.uniqueKey ?? createHash('sha256').update(JSON.stringify([h.party, amount, h.date, h.params ?? null, h.body.allocations ?? null])).digest('hex');
  const names = new Map((await staffUsers()).map((u) => [u.id, u.name]));
  try {
    const row = await prisma.approval_held.create({
      data: {
        document_type: h.type, doc_number: h.docNumber.slice(0, 255), party: h.party.slice(0, 255), description: h.description?.slice(0, 2000) || null,
        amount, entry_date: h.date, payload: text, pending_key: `${h.type}|${key}`.slice(0, 255),
        created_by: h.claims.sub, created_by_name: (names.get(h.claims.sub) ?? h.claims.email ?? 'User').slice(0, 255),
      },
    });
    return { id: row.id, doc_number: row.doc_number, amount };
  } catch (e: any) {
    if (e?.code === 'P2002') throw new HttpError(409, `${HELD_LABEL[h.type]} ${h.docNumber} is already waiting for approval`);
    throw e;
  }
}

/** Wraps a posting route: without an active workflow it runs unchanged, with one the request is stored. */
export function heldRoute(
  type: HeldType, kind: string, handler: (req: Request, res: Response) => Promise<any>,
  setDate: Kind['setDate'], describe: (req: Request) => Promise<Pick<HeldInput, 'docNumber' | 'party' | 'date' | 'description' | 'uniqueKey'>>,
) {
  registerHeldKind(kind, { execute: callHandler(handler), setDate });
  return async (req: Request, res: Response) => {
    try {
      if (!(await activeWorkflow(type))) return handler(req, res);
      const claims = (req as any).user as Claims;
      if (!dbAllowed(claims?.role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to post vouchers' });
      const body = { ...(req.body || {}) };
      if (kind === 'vendor-payment') {
        // A PV number shown on the form is only a preview and may be used by another payment before this one is approved.
        if (/^PV-/i.test(String(body.reference_no ?? ''))) delete body.reference_no;
        delete body.idempotency_key;
      }
      const held = await holdForApproval({ type, kind, body, params: req.params, claims, ...(await describe(req)) });
      return res.status(202).json({ data: { held: true, ...held, message: `${HELD_LABEL[type]} ${held.doc_number} was sent for approval. It is posted after the last approval.` } });
    } catch (e: any) {
      if (e?.status) return res.status(e.status).json({ error: e.message });
      console.error(`[held:${kind}]`, e?.message);
      return res.status(500).json({ error: 'The request could not be sent for approval' });
    }
  };
}

const AP = '21000';
const BANK_OR_CASH = /^12[01]00/;
/** Money leaving the bank or cash to a supplier may not go around the approval of supplier payments. */
export async function assertNotUnapprovedPayment(lines: { account_code?: any; debit?: any; credit?: any }[]) {
  const paid = lines.some((l) => String(l.account_code ?? '').startsWith(AP) && Number(l.debit) > 0)
    && lines.some((l) => BANK_OR_CASH.test(String(l.account_code ?? '')) && Number(l.credit) > 0);
  if (paid && await activeWorkflow('SUPPLIER_PAYMENT')) {
    throw new HttpError(409, 'Supplier payments need approval. Enter this as a Supplier Payment in Finance, so it can be sent for approval.');
  }
}

/** Date typed by the approver, checked. The posting itself refuses a closed month. */
export function ledgerDate(input: unknown, stored: string): string {
  if (input === undefined || input === null || input === '') return stored;
  const date = String(input);
  const at = new Date(`${date}T00:00:00Z`);
  if (!DATE.test(date) || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== date) throw new HttpError(400, 'Enter a valid ledger date');
  return date;
}

export async function decideHeld(type: HeldType, id: string, decision: 'APPROVED' | 'REJECTED', claims: Claims, comment?: unknown, dateInput?: unknown, areas?: Set<Area>) {
  const label = HELD_LABEL[type];
  const note = String(comment ?? '').trim().slice(0, 1000) || null;
  if (decision === 'REJECTED' && !note) throw new HttpError(400, 'Give a reason for the rejection');
  const held = await prisma.approval_held.findFirst({ where: { id, document_type: type } });
  if (!held) throw new HttpError(404, `${label} not found`);
  const wf = await activeWorkflow(type);
  const names = new Map((await staffUsers()).map((u) => [u.id, u.name]));
  const amount = Number(held.amount);
  const readHistory = (client: any) => (wf
    ? client.approval_decisions.findMany({ where: { document_type: type, document_id: id, workflow_id: wf.id }, orderBy: { seq: 'asc' } })
    : Promise.resolve([]));

  // Who may decide now, and whether this decision is the last one.
  const stand = (history: any[]) => {
    if (!wf) {
      if (!covers(type, claims.role, areas)) throw new HttpError(403, 'Your access cannot approve this document');
      return { step: { id: 'none', name: 'Approval' }, last: true, waitingFor: null as string | null };
    }
    const now = progress(wf.steps, history.map(toDecision), amount);
    const may = now.next ? now.next.approver_ids : now.required.flatMap((s) => s.approver_ids);
    const who = (ids: string[]) => [...new Set(ids)].map((a) => names.get(a) ?? 'a removed user').join(' or ');
    if (!may.includes(claims.sub)) throw new HttpError(403, `${label} ${held.doc_number} is waiting for ${who(may)}${now.next ? ` (${now.next.name})` : ''}`);
    const step = now.next ?? now.required[now.required.length - 1];
    const after = progress(wf.steps, [...history.map(toDecision), { step_id: step.id, decision: 'APPROVED', amount }], amount);
    return { step, last: !after.next, waitingFor: after.next ? who(after.next.approver_ids) : null };
  };

  const lock = async (tx: any) => {
    // First statement of the transaction: a second approver waits here and then sees the first one's decision.
    const rows = await tx.$queryRaw<any[]>`SELECT status FROM approval_held WHERE id = ${id} FOR UPDATE`;
    if (rows[0]?.status !== 'PENDING') throw new HttpError(409, `${label} ${held.doc_number} is ${String(rows[0]?.status ?? 'removed').toLowerCase()} already`);
  };
  const record = async (tx: any, expectLast: boolean | null) => {
    const s = stand(await readHistory(tx));
    if (expectLast !== null && s.last !== expectLast) throw new HttpError(409, 'Another approver just decided. Reload and try again.');
    await tx.approval_decisions.create({
      data: {
        workflow_id: wf?.id ?? 'none', document_type: type, document_id: id, step_id: s.step.id, step_name: s.step.name, decision, amount,
        decided_by: claims.sub, decided_by_name: names.get(claims.sub) ?? claims.email ?? 'User', comment: note,
      },
    });
    return s;
  };

  if (held.status !== 'PENDING') throw new HttpError(409, `${label} ${held.doc_number} is ${held.status.toLowerCase()} already`);
  const s = stand(await readHistory(prisma));

  if (decision === 'REJECTED' || !s.last) {
    return txn(async (tx) => {
      await lock(tx);
      const done = await record(tx, decision === 'REJECTED' ? null : false);
      if (decision === 'REJECTED') await tx.approval_held.update({ where: { id }, data: { status: 'REJECTED', pending_key: null, updated_at: new Date() } });
      return { doc_number: held.doc_number, status: decision === 'REJECTED' ? 'REJECTED' : 'PENDING', waiting_for: decision === 'REJECTED' ? null : done.waitingFor };
    });
  }

  const payload: Payload = JSON.parse(held.payload);
  const kind = KINDS[payload.kind];
  if (!kind) throw new HttpError(500, 'This request can no longer be carried out');
  const date = ledgerDate(dateInput, held.entry_date);
  kind.setDate(payload.body, date);
  const run: ApprovalRun = {
    trial: false,
    before: lock,
    after: async (tx, result) => {
      if (type !== 'LEASE' && Math.abs(Number(run.amount) - amount) > 0.005) throw new HttpError(409, 'The amount is no longer the one that was approved. Reject this request and enter it again.');
      const reference = type === 'LEASE' ? held.doc_number : run.voucherNumber ?? held.doc_number;
      await kind.after?.(tx, payload, date, result);
      await record(tx, true);
      await tx.approval_held.update({ where: { id }, data: { status: 'POSTED', pending_key: null, entry_date: date, result_ref: reference, updated_at: new Date() } });
    },
  };
  try {
    await runApproval(run, () => kind.execute(payload));
  } catch (e) {
    // After the commit only the answer can fail, for example a balance read for the screen. The entry is posted.
    if (!run.committed) throw e;
    console.error('[held] posted, but the answer failed:', (e as any)?.message);
  }
  if (!run.committed) throw new HttpError(500, 'The entry was not posted. Try again.');
  return { doc_number: held.doc_number, status: 'POSTED', waiting_for: null, reference: type === 'LEASE' ? held.doc_number : run.voucherNumber ?? null };
}

export async function cancelHeld(id: string, claims: Claims) {
  const r = await prisma.approval_held.updateMany({
    where: { id, status: 'PENDING', created_by: claims.sub }, data: { status: 'CANCELLED', pending_key: null, updated_at: new Date() },
  });
  if (!r.count) throw new HttpError(409, 'Only your own requests that are still waiting can be withdrawn');
  return { cancelled: true };
}

/** Requests waiting for approval, and those decided in the last 30 days, that this user may see. */
export async function listHeld(types: HeldType[], claims: Claims, areas?: Set<Area>) {
  const rows = await prisma.approval_held.findMany({
    where: { document_type: { in: types }, OR: [{ status: 'PENDING' }, { updated_at: { gte: new Date(Date.now() - 30 * 86400_000) } }] },
    orderBy: { created_at: 'desc' }, take: 500,
  });
  if (!rows.length) return [];
  const flows = new Map(await Promise.all(types.map(async (t) => [t, await activeWorkflow(t)] as const)));
  const history = await prisma.approval_decisions.findMany({ where: { document_id: { in: rows.map((r) => r.id) } }, orderBy: { seq: 'asc' } });
  const names = new Map((await staffUsers()).map((u) => [u.id, u.name]));
  const seesAll = (t: HeldType) => covers(t, claims.role, areas);
  return rows.flatMap((r) => {
    const type = r.document_type as HeldType;
    const wf = flows.get(type);
    const mine = history.filter((h) => h.document_id === r.id);
    let step = 'Approval', waiting_for = '', can_decide = false, last = true;
    if (r.status === 'PENDING') {
      if (wf) {
        const amount = Number(r.amount), done = mine.filter((h) => h.workflow_id === wf.id).map(toDecision), now = progress(wf.steps, done, amount);
        const ids = [...new Set(now.next ? now.next.approver_ids : now.required.flatMap((s) => s.approver_ids))];
        step = `Step ${now.position} of ${now.required.length}: ${now.next?.name ?? 'Final confirmation'}`;
        waiting_for = ids.map((a) => names.get(a) ?? 'a removed user').join(' or ');
        can_decide = ids.includes(claims.sub);
        last = now.remaining <= 1;
      } else can_decide = seesAll(type);
    }
    const own = r.created_by === claims.sub;
    if (!own && !can_decide && !seesAll(type)) return [];
    return [{
      id: r.id, document_type: type, doc_number: r.doc_number, party: r.party, description: r.description, amount: Number(r.amount), entry_date: r.entry_date,
      status: r.status, result_ref: r.result_ref, created_by_name: r.created_by_name, created_at: r.created_at, own, step, waiting_for, can_decide, last,
      decisions: mine.map((h) => ({ step_name: h.step_name, decision: h.decision, by: h.decided_by_name, comment: h.comment, at: h.decided_at, amount: Number(h.amount) })),
    }];
  });
}

// ── Leases ───────────────────────────────────────────────────────────────────
export function registerLeaseKind(createLease: (input: any) => Promise<any>) {
  registerHeldKind('lease', {
    execute: (p) => createLease(structuredClone(p.body)),
    setDate: (body, date) => { body.transaction_date = date; },
    // Receipts entered with a renewal, and the reservation the lease came from, are completed with the lease.
    after: async (tx, p, date, result) => {
      const lease = result.created;
      for (const v of p.body.approval_followup?.vouchers ?? []) {
        await postManualVoucher({
          voucher_date: date, voucher_type: 'Receipt', reference_no: v.voucher_number, description: v.description, lines: v.lines ?? [],
          property_id: lease.property_id, unit_id: lease.unit_id, customer_id: lease.customer_id, lease_id: lease.id, created_by: p.creator.sub,
        }, tx);
      }
      const reservation = p.body.approval_followup?.reservation_id;
      if (reservation) await tx.reservations.updateMany({ where: { id: String(reservation) }, data: { status: 'converted' } });
    },
  });
}

/** Stores the lease and stops the creation. The message starts with "Sent for approval", which the screens recognise. */
export async function holdLease(body: any): Promise<never> {
  const claims = currentUser() as Claims | undefined;
  if (!claims?.sub) throw new HttpError(403, 'New leases need approval. Sign in to send this one.');
  const customer = body.customer_id ? await prisma.customers.findFirst({ where: { id: String(body.customer_id) }, select: { full_name: true } }) : null;
  const unit = body.unit_id ? await prisma.units.findFirst({ where: { id: String(body.unit_id) }, select: { unit_ref: true } }) : null;
  const start = day(body.commencement_date) || new Date(body.commencement_date).toISOString().slice(0, 10);
  let number = String(body.lease_number || 'New lease');
  // The screen numbers a new lease from the leases it can see, so two waiting ones would get the same number.
  const auto = /^(LS-L)(\d+)$/i.exec(number);
  if (auto) {
    let n = Number(auto[2]);
    const taken = async (no: string) => (await prisma.leases.count({ where: { lease_number: no } })) + (await prisma.approval_held.count({ where: { document_type: 'LEASE', status: 'PENDING', doc_number: no } })) > 0;
    while (await taken(`${auto[1]}${n}`)) n += 1;
    number = `${auto[1]}${n}`;
    body = { ...body, lease_number: number };
  }
  await holdForApproval({
    type: 'LEASE', kind: 'lease', body, claims, docNumber: number, party: customer?.full_name || 'Tenant not chosen', uniqueKey: body.unit_id ? `${body.unit_id}|${start}` : number,
    amount: Number(body.rental_amount ?? 0), date: day(body.transaction_date) || today(),
    description: `${body.previous_lease_id || body.previous_lease_number ? 'Renewal' : 'New lease'}${unit ? `, unit ${unit.unit_ref}` : ''}, ${start} to ${day(body.expiry_date) || new Date(body.expiry_date).toISOString().slice(0, 10)}`,
  });
  throw new HttpError(409, `Sent for approval: ${number} becomes active after the last approval.`);
}
