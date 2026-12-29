// server/services/material-requests.ts
// Work order materials: request -> approval by an admin -> release from the store -> job completed -> order closed.
// A release takes the stock, records the issue, books the cost and adds it to the work order in one transaction.
import { randomUUID } from 'node:crypto';
import prisma, { txn } from '../lib/prisma';
import { HttpError } from '../lib/errors';
import { money } from '../lib/money';
import { currentTenantId } from '../lib/tenant-context';
import { postManualVoucher } from '../lib/finance-rpc';
import { assertModulePeriodOpen } from '../lib/module-periods';
import { ensureStockInventoryAccountTx } from '../lib/vendor-ledger';
import { issueDay, issuePlace } from '../lib/issue-place';

const DEFAULT_EXPENSE = '51004006';   // Cost of CMEP Materials, the same default as material issues
const FINISHED = ['completed', 'closed', 'cancelled'];
const tenant = () => currentTenantId() ?? process.env.DEFAULT_TENANT_ID ?? 'a0000000-0000-0000-0000-000000000001';
const text = (v: unknown, max = 255): string | null => String(v ?? '').trim().slice(0, max) || null;

async function workOrder(db: any, ref: unknown) {
  const wo = await db.maintenance_work_orders.findFirst({ where: { wo_number: String(ref || '') } });
  if (!wo) throw new HttpError(404, 'Work order not found. Save the work order first.');
  return wo;
}
const assertOpen = (wo: any) => {
  if (FINISHED.includes(String(wo.status))) throw new HttpError(409, `Work order ${wo.wo_number} is ${wo.status}. No more materials can be added.`);
};

/** Locks the request rows so two people cannot decide or release the same one at once. */
async function lockRequests(tx: any, ids: unknown, from: string[]) {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
  if (!wanted.length) throw new HttpError(400, 'Select at least one material');
  const rows: any[] = [];
  for (const id of wanted.sort()) {
    const [row] = await tx.$queryRaw`SELECT * FROM maintenance_material_requests WHERE id = ${id} AND tenant_id = ${tenant()} FOR UPDATE`;
    if (!row) throw new HttpError(404, 'Material request not found');
    if (!from.includes(row.status)) throw new HttpError(409, `${row.item_name} is already ${String(row.status).toLowerCase()}. Refresh and try again.`);
    rows.push(row);
  }
  return rows;
}

export async function listRequests(workOrderRef?: string) {
  const org = tenant();
  const rows = workOrderRef
    ? await prisma.$queryRaw`SELECT * FROM maintenance_material_requests WHERE tenant_id = ${org} AND work_order_ref = ${workOrderRef} ORDER BY requested_at, item_name`
    : await prisma.$queryRaw`SELECT * FROM maintenance_material_requests WHERE tenant_id = ${org} AND status IN ('REQUESTED', 'APPROVED') ORDER BY requested_at, item_name`;
  return (rows as any[]).map((r) => ({ ...r, quantity: Number(r.quantity) }));
}

/** Items the store holds, for the request picker. */
export async function storeItems() {
  const parts = await prisma.inventory_parts.findMany({ where: { sku: { not: null } }, orderBy: { name: 'asc' } });
  const master = await prisma.procurement_items.findMany({
    where: { item_code: { in: parts.map((p) => p.sku!) } }, select: { item_code: true, unit_of_measure: true } as any,
  }) as any[];
  const uom = new Map(master.map((m) => [m.item_code, m.unit_of_measure]));
  return parts.map((p) => ({ code: p.sku, name: p.name, available: Number(p.quantity_on_hand), uom: uom.get(p.sku) || 'Nos' }));
}

export async function createRequest(b: any, user: string) {
  const lines = Array.isArray(b?.lines) ? b.lines : [];
  if (!lines.length) throw new HttpError(400, 'Add at least one material');
  return txn(async (tx: any) => {
    const wo = await workOrder(tx, b.work_order_ref);
    assertOpen(wo);
    const requestNo = `MR-${randomUUID().slice(0, 8).toUpperCase()}`;
    const seen = new Set<string>();
    for (const line of lines) {
      const code = String(line?.item_code || '');
      const quantity = Number(line?.quantity);
      const part = await tx.inventory_parts.findFirst({ where: { sku: code } });
      if (!part) throw new HttpError(400, `Item ${code || '(blank)'} is not held in the store. Raise a purchase request for it.`);
      if (!Number.isInteger(quantity) || quantity < 1) throw new HttpError(400, `${part.name}: enter a whole quantity above zero`);
      if (seen.has(code)) throw new HttpError(400, `${part.name} is listed twice`);
      seen.add(code);
      await tx.$executeRaw`INSERT INTO maintenance_material_requests
        (id, request_no, work_order_ref, item_code, item_name, quantity, remarks, requested_by, tenant_id)
        VALUES (${randomUUID()}, ${requestNo}, ${wo.wo_number}, ${code}, ${part.name}, ${quantity}, ${text(b.remarks, 500)}, ${text(user)}, ${tenant()})`;
    }
    return { request_no: requestNo, lines: seen.size };
  });
}

export async function decideRequests(ids: unknown, decision: 'APPROVED' | 'REJECTED' | 'CANCELLED', user: string) {
  return txn(async (tx: any) => {
    const rows = await lockRequests(tx, ids, decision === 'CANCELLED' ? ['REQUESTED', 'APPROVED'] : ['REQUESTED']);
    if (decision === 'APPROVED') for (const r of rows) assertOpen(await workOrder(tx, r.work_order_ref));
    for (const r of rows) {
      await tx.$executeRaw`UPDATE maintenance_material_requests SET status = ${decision}, decided_by = ${text(user)}, decided_at = NOW(6) WHERE id = ${r.id}`;
    }
    return { updated: rows.length };
  });
}

export async function releaseRequests(ids: unknown, user: string) {
  return txn(async (tx: any) => {
    const rows = await lockRequests(tx, ids, ['APPROVED']);
    if (new Set(rows.map((r) => r.work_order_ref)).size > 1) throw new HttpError(400, 'Release one work order at a time');
    const wo = await workOrder(tx, rows[0].work_order_ref);
    assertOpen(wo);
    const today = new Date().toISOString().slice(0, 10);
    const day = issueDay(wo.scheduled_date, today);
    await assertModulePeriodOpen('PROCUREMENT', day, tx);
    const place = await issuePlace(tx, wo.property, wo.unit_ref);

    let total = 0;
    const usageIds: string[] = [];
    for (const r of rows) {
      const quantity = Number(r.quantity);
      const part = await tx.inventory_parts.findFirst({ where: { sku: r.item_code } });
      if (!part) throw new HttpError(409, `${r.item_name} is no longer in the store`);
      const taken = await tx.$executeRaw`UPDATE inventory_parts SET quantity_on_hand = quantity_on_hand - ${quantity}
        WHERE id = ${part.id} AND quantity_on_hand >= ${quantity}`;
      if (!taken) {
        const now = await tx.inventory_parts.findFirst({ where: { id: part.id } });
        throw new HttpError(409, `Not enough ${r.item_name} in store: ${now?.quantity_on_hand ?? 0} held, ${quantity} needed. Nothing was released.`);
      }
      const cost = money(quantity * (Number(part.unit_cost) || 0));
      total = money(total + cost);
      const usage = await tx.material_usage.create({
        data: {
          part_id: part.id, item_code: r.item_code, quantity, cost, work_order_ref: wo.wo_number, budget_head_code: wo.budget_head_code,
          property: wo.property, unit_ref: wo.unit_ref, issued_to: wo.assigned_to, remarks: `Material request ${r.request_no}`,
          ...(day === today ? {} : { created_at: new Date(`${day}T12:00:00.000Z`) }),
        },
      });
      usageIds.push(usage.id);
      await tx.$executeRaw`UPDATE maintenance_material_requests SET status = 'RELEASED', released_by = ${text(user)}, released_at = NOW(6), usage_id = ${usage.id} WHERE id = ${r.id}`;
    }

    let voucher: string | null = null;
    if (total > 0) {
      const expense = wo.budget_head_code || DEFAULT_EXPENSE;
      const account = String(expense).startsWith('5')
        ? await tx.fin_coa_accounts.findFirst({ where: { account_code: expense, is_active: true } })
        : null;
      if (!account) throw new HttpError(400, `${expense} is not an active expense account. Change it on the work order.`);
      const posted = await postManualVoucher({
        voucher_date: day, voucher_type: 'Journal', reference_no: `MI-${usageIds[0].slice(0, 18)}`, idempotency_key: `MATERIAL_RELEASE:${usageIds[0]}`,
        description: `Material issue — ${rows.length} item(s) to ${wo.wo_number}`,
        lines: [
          { account_code: account.account_code, debit: total, credit: 0, ...place },
          { account_code: await ensureStockInventoryAccountTx(tx), debit: 0, credit: total, ...place },
        ],
      } as any, tx);
      voucher = (posted?.[0] as any)?.voucher_number ?? null;
      for (const id of voucher ? usageIds : []) await tx.material_usage.update({ where: { id }, data: { voucher_ref: voucher } });
    }
    await tx.maintenance_work_orders.update({ where: { id: wo.id }, data: { actual_cost: money(Number(wo.actual_cost || 0) + total), updated_at: new Date() } });
    return { released: rows.length, cost: total, voucher_number: voucher };
  });
}

export async function closeWorkOrder(ref: string) {
  return txn(async (tx: any) => {
    const wo = await workOrder(tx, ref);
    if (wo.status !== 'completed') throw new HttpError(409, 'Mark the job completed before closing the work order');
    const [open] = await tx.$queryRaw`SELECT COUNT(*) AS n FROM maintenance_material_requests
      WHERE tenant_id = ${tenant()} AND work_order_ref = ${wo.wo_number} AND status IN ('REQUESTED', 'APPROVED')`;
    if (Number(open.n)) throw new HttpError(409, 'Release or cancel the pending materials before closing the work order');
    await tx.maintenance_work_orders.update({ where: { id: wo.id }, data: { status: 'closed', updated_at: new Date() } });
    return { status: 'closed' };
  });
}
