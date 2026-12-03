// server/routes/accruals.ts
// Recurring Expense Accrual Setup, Approval Workflow, Lifecycle Controls, and Manual "Post Due Accruals" Engine.
import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import prisma, { txn } from '../lib/prisma';
import { money } from '../lib/money';
import { HttpError } from '../lib/errors';
import { nextIntSequence, postManualVoucher } from '../lib/finance-rpc';
import { buildAccrualSchedule, parseIsoDateParts } from '../lib/accrual-schedule';

const router = Router();

const ACCRUAL_ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'ADMIN', 'FINANCE']);

function assertAccrualAccess(req: Request, res: Response): boolean {
  const role = String((req as any).user?.role || '').toUpperCase();
  if (!ACCRUAL_ALLOWED_ROLES.has(role)) {
    res.status(403).json({ error: 'Only Finance and Admin roles are authorized to manage or post accruals.' });
    return false;
  }
  return true;
}

function toYmd(v: any): string {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

async function resolveTargetDimension(input: {
  property_id?: string | null;
  cost_center_id?: string | null;
  cost_center_label?: string | null;
}) {
  const rawPropId = input.property_id ? String(input.property_id).trim() : '';
  const rawCcId = input.cost_center_id ? String(input.cost_center_id).trim() : '';
  const rawLabel = input.cost_center_label ? String(input.cost_center_label).trim() : '';

  let propertyId: string | null = null;
  let propertyName: string | null = null;
  let costCenterId: string | null = null;
  let costCenterLabel: string | null = rawLabel || null;

  if (rawPropId) {
    const prop = await prisma.properties.findFirst({
      where: { id: rawPropId },
      select: { id: true, title: true, property_code: true, cost_center_code: true, cost_center_name: true },
    });
    if (!prop) throw new HttpError(404, 'Selected Property was not found.');
    propertyId = prop.id;
    propertyName = prop.title;
    costCenterLabel = prop.title;

    if (rawCcId) {
      const cc = await prisma.fin_cost_centers.findFirst({ where: { id: Number(rawCcId) || -1 } });
      if (cc) costCenterId = String(cc.id);
    } else {
      const candidates = [prop.cost_center_code, prop.property_code, prop.title].filter(Boolean) as string[];
      if (candidates.length) {
        const cc = await prisma.fin_cost_centers.findFirst({
          where: { OR: [{ code: { in: candidates } }, { name: { in: candidates } }] },
        });
        if (cc) costCenterId = String(cc.id);
      }
    }
  } else if (rawCcId) {
    const ccNum = Number(rawCcId);
    const cc = Number.isFinite(ccNum)
      ? await prisma.fin_cost_centers.findFirst({ where: { id: ccNum } })
      : await prisma.fin_cost_centers.findFirst({ where: { code: rawCcId } });
    if (!cc) throw new HttpError(404, 'Selected Cost Centre was not found.');
    costCenterId = String(cc.id);
    costCenterLabel = cc.name || cc.code;

    // Auto-map to Property if this Cost Centre belongs to a property
    const matchedProp = await prisma.properties.findFirst({
      where: {
        OR: [
          { cost_center_code: cc.code },
          { property_code: cc.code },
          { title: cc.name },
          { cost_center_name: cc.name },
        ],
      },
      select: { id: true, title: true },
    });
    if (matchedProp) {
      propertyId = matchedProp.id;
      propertyName = matchedProp.title;
    }
  } else if (rawLabel && /head office|corporate/i.test(rawLabel)) {
    costCenterLabel = 'Corporate Office / Head Office';
  } else if (rawLabel) {
    // Allow fallback match by property title or cost center name
    const matchedProp = await prisma.properties.findFirst({
      where: { OR: [{ title: rawLabel }, { property_code: rawLabel }] },
      select: { id: true, title: true },
    });
    if (matchedProp) {
      propertyId = matchedProp.id;
      propertyName = matchedProp.title;
      costCenterLabel = matchedProp.title;
    } else {
      const cc = await prisma.fin_cost_centers.findFirst({
        where: { OR: [{ name: rawLabel }, { code: rawLabel }] },
      });
      if (cc) {
        costCenterId = String(cc.id);
        costCenterLabel = cc.name;
      }
    }
  } else {
    throw new HttpError(400, 'Property / Cost Centre is required.');
  }

  return { propertyId, propertyName, costCenterId, costCenterLabel };
}

async function resolveActiveCoaAccounts(debitCode: string, creditCode: string) {
  const drCode = String(debitCode || '').trim();
  const crCode = String(creditCode || '').trim();
  if (!drCode || !crCode) throw new HttpError(400, 'Both Debit and Credit GL accounts are required.');
  if (drCode === crCode) throw new HttpError(400, 'Debit and Credit accounts cannot be the same.');

  const accounts = await prisma.fin_coa_accounts.findMany({
    where: { account_code: { in: [drCode, crCode] }, is_active: true },
    select: { account_code: true, account_name: true },
  });
  const byCode = new Map(accounts.map((a) => [a.account_code, a.account_name]));
  if (!byCode.has(drCode)) throw new HttpError(400, `Debit account "${drCode}" is not active in the Chart of Accounts.`);
  if (!byCode.has(crCode)) throw new HttpError(400, `Credit account "${crCode}" is not active in the Chart of Accounts.`);

  return {
    debit_account_code: drCode,
    debit_account_name: `${drCode} - ${byCode.get(drCode)}`,
    credit_account_code: crCode,
    credit_account_name: `${crCode} - ${byCode.get(crCode)}`,
  };
}

function serializeSchedule(row: any, asOfYmd: string) {
  const lines = (row.fin_accrual_lines || []).map((l: any) => ({
    id: l.id,
    schedule_id: l.schedule_id,
    line_number: l.line_number,
    posting_date: toYmd(l.posting_date),
    period_label: l.period_label,
    days_count: l.days_count,
    amount: money(l.amount),
    description: l.description,
    status: l.status,
    voucher_id: l.voucher_id,
    voucher_number: l.voucher_number,
    posted_at: l.posted_at ? new Date(l.posted_at).toISOString() : null,
    posted_by: l.posted_by,
    last_error: l.last_error,
  }));

  const postedLines = lines.filter((l: any) => l.status === 'POSTED');
  const pendingLines = lines.filter((l: any) => l.status === 'PENDING');
  const dueLines =
    row.status === 'ACTIVE' && row.approval_status === 'APPROVED'
      ? pendingLines.filter((l: any) => l.posting_date <= asOfYmd)
      : [];

  return {
    id: row.id,
    accrual_number: row.accrual_number,
    setup_date: toYmd(row.setup_date),
    frequency: row.frequency,
    period_from: toYmd(row.period_from),
    period_to: toYmd(row.period_to),
    total_amount: money(row.total_amount),
    debit_account_code: row.debit_account_code,
    debit_account_name: row.debit_account_name,
    credit_account_code: row.credit_account_code,
    credit_account_name: row.credit_account_name,
    description: row.description,
    property_id: row.property_id,
    property_name: row.property_name,
    cost_center_id: row.cost_center_id,
    cost_center_label: row.cost_center_label,
    status: row.status,
    approval_status: row.approval_status,
    approved_by: row.approved_by,
    approved_at: row.approved_at ? new Date(row.approved_at).toISOString() : null,
    rejected_by: row.rejected_by,
    rejected_at: row.rejected_at ? new Date(row.rejected_at).toISOString() : null,
    rejection_reason: row.rejection_reason,
    terminated_by: row.terminated_by,
    terminated_at: row.terminated_at ? new Date(row.terminated_at).toISOString() : null,
    termination_reason: row.termination_reason,
    created_by: row.created_by,
    created_at: row.created_at ? new Date(row.created_at).toISOString() : null,
    lines,
    summary: {
      total_count: lines.length,
      posted_count: postedLines.length,
      pending_count: pendingLines.length,
      due_count: dueLines.length,
      posted_amount: money(postedLines.reduce((s: number, l: any) => s + l.amount, 0)),
      remaining_amount: money(pendingLines.reduce((s: number, l: any) => s + l.amount, 0)),
      due_amount: money(dueLines.reduce((s: number, l: any) => s + l.amount, 0)),
    },
  };
}

// Live preview calculation endpoint (single source of truth for 30-day pro-ration, month-end dates & rounding).
router.post('/preview', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const b = req.body || {};
    const schedule = buildAccrualSchedule({
      frequency: b.frequency,
      period_from: b.period_from,
      period_to: b.period_to,
      total_amount: Number(b.total_amount),
      description: b.description,
    });
    res.json({ data: schedule });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Invalid accrual schedule input' });
  }
});

// List accrual schedules + lines
router.get('/', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const asOfRaw = String(req.query.as_of || '').trim();
    const asOfYmd = /^\d{4}-\d{2}-\d{2}$/.test(asOfRaw) ? asOfRaw : new Date().toISOString().slice(0, 10);
    const where: any = {};
    if (req.query.status) where.status = String(req.query.status).toUpperCase();
    if (req.query.approval_status) where.approval_status = String(req.query.approval_status).toUpperCase();

    const rows = await prisma.fin_accrual_schedules.findMany({
      where,
      orderBy: [{ created_at: 'desc' }],
      include: {
        fin_accrual_lines: {
          orderBy: { line_number: 'asc' },
        },
      },
    });
    res.json({ data: rows.map((r) => serializeSchedule(r, asOfYmd)), as_of: asOfYmd });
  } catch (e: any) {
    console.error('[accruals:list]', e?.message);
    res.status(500).json({ error: 'Failed to load accrual schedules' });
  }
});

// Create new accrual schedule (starts as ACTIVE + PENDING_APPROVAL)
router.post('/', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const b = req.body || {};
    const setupDate = parseIsoDateParts(b.setup_date || new Date().toISOString().slice(0, 10)).iso;
    const generated = buildAccrualSchedule({
      frequency: b.frequency,
      period_from: b.period_from,
      period_to: b.period_to,
      total_amount: Number(b.total_amount),
      description: b.description,
    });
    const accounts = await resolveActiveCoaAccounts(b.debit_account_code, b.credit_account_code);
    const dim = await resolveTargetDimension({
      property_id: b.property_id,
      cost_center_id: b.cost_center_id,
      cost_center_label: b.cost_center_label,
    });

    const userId = (req as any).user?.id ? String((req as any).user.id) : null;
    const seq = await nextIntSequence(`fin_accrual_${setupDate.slice(0, 4)}`);
    const accrualNumber = `ACR-${setupDate.slice(0, 4)}-${String(seq).padStart(5, '0')}`;
    const scheduleId = randomUUID();

    const created = await txn(async (tx) => {
      await tx.fin_accrual_schedules.create({
        data: {
          id: scheduleId,
          accrual_number: accrualNumber,
          setup_date: new Date(`${setupDate}T00:00:00.000Z`),
          frequency: generated.frequency,
          period_from: new Date(`${generated.period_from}T00:00:00.000Z`),
          period_to: new Date(`${generated.period_to}T00:00:00.000Z`),
          total_amount: generated.total_amount,
          debit_account_code: accounts.debit_account_code,
          debit_account_name: accounts.debit_account_name,
          credit_account_code: accounts.credit_account_code,
          credit_account_name: accounts.credit_account_name,
          description: String(b.description).trim(),
          property_id: dim.propertyId,
          property_name: dim.propertyName,
          cost_center_id: dim.costCenterId,
          cost_center_label: dim.costCenterLabel,
          status: 'ACTIVE',
          approval_status: 'PENDING_APPROVAL',
          created_by: userId,
        },
      });

      for (const line of generated.lines) {
        await tx.fin_accrual_lines.create({
          data: {
            id: randomUUID(),
            schedule_id: scheduleId,
            line_number: line.line_number,
            posting_date: new Date(`${line.posting_date}T00:00:00.000Z`),
            period_label: line.period_label,
            days_count: line.days_count,
            amount: line.amount,
            description: line.description,
            status: 'PENDING',
          },
        });
      }

      return tx.fin_accrual_schedules.findFirst({
        where: { id: scheduleId },
        include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
      });
    });

    res.status(201).json({ data: serializeSchedule(created, new Date().toISOString().slice(0, 10)) });
  } catch (e: any) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    res.status(400).json({ error: e?.message || 'Failed to create accrual schedule' });
  }
});

// Approve schedule before entries can post
router.post('/:id/approve', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const id = String(req.params.id);
    const existing = await prisma.fin_accrual_schedules.findFirst({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Accrual schedule not found.' });
    if (existing.status === 'TERMINATED' || existing.status === 'COMPLETED') {
      return res.status(409).json({ error: `Cannot approve a ${existing.status.toLowerCase()} accrual schedule.` });
    }
    const userId = (req as any).user?.id ? String((req as any).user.id) : null;
    const updated = await prisma.fin_accrual_schedules.update({
      where: { id },
      data: {
        approval_status: 'APPROVED',
        approved_by: userId,
        approved_at: new Date(),
        rejection_reason: null,
      },
      include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
    });
    res.json({ data: serializeSchedule(updated, new Date().toISOString().slice(0, 10)) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Failed to approve accrual schedule' });
  }
});

// Reject schedule
router.post('/:id/reject', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const id = String(req.params.id);
    const reason = String(req.body?.reason || '').trim() || 'Rejected by Finance/Admin';
    const existing = await prisma.fin_accrual_schedules.findFirst({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Accrual schedule not found.' });
    if (existing.status === 'TERMINATED' || existing.status === 'COMPLETED') {
      return res.status(409).json({ error: `Cannot reject a ${existing.status.toLowerCase()} accrual schedule.` });
    }
    const userId = (req as any).user?.id ? String((req as any).user.id) : null;
    const updated = await prisma.fin_accrual_schedules.update({
      where: { id },
      data: {
        approval_status: 'REJECTED',
        rejected_by: userId,
        rejected_at: new Date(),
        rejection_reason: reason,
      },
      include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
    });
    res.json({ data: serializeSchedule(updated, new Date().toISOString().slice(0, 10)) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Failed to reject accrual schedule' });
  }
});

// Pause active schedule
router.post('/:id/pause', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const id = String(req.params.id);
    const existing = await prisma.fin_accrual_schedules.findFirst({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Accrual schedule not found.' });
    if (existing.status !== 'ACTIVE') {
      return res.status(409).json({ error: `Only active schedules can be paused (current status: ${existing.status}).` });
    }
    const updated = await prisma.fin_accrual_schedules.update({
      where: { id },
      data: { status: 'PAUSED' },
      include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
    });
    res.json({ data: serializeSchedule(updated, new Date().toISOString().slice(0, 10)) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Failed to pause accrual schedule' });
  }
});

// Resume paused schedule
router.post('/:id/resume', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const id = String(req.params.id);
    const existing = await prisma.fin_accrual_schedules.findFirst({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Accrual schedule not found.' });
    if (existing.status !== 'PAUSED') {
      return res.status(409).json({ error: `Only paused schedules can be resumed (current status: ${existing.status}).` });
    }
    const updated = await prisma.fin_accrual_schedules.update({
      where: { id },
      data: { status: 'ACTIVE' },
      include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
    });
    res.json({ data: serializeSchedule(updated, new Date().toISOString().slice(0, 10)) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Failed to resume accrual schedule' });
  }
});

// Early termination / cancel remaining unposted installments
router.post('/:id/terminate', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const id = String(req.params.id);
    const reason = String(req.body?.reason || '').trim() || 'Early termination';
    const userId = (req as any).user?.id ? String((req as any).user.id) : null;

    const existing = await prisma.fin_accrual_schedules.findFirst({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Accrual schedule not found.' });
    if (existing.status === 'TERMINATED' || existing.status === 'COMPLETED') {
      return res.status(409).json({ error: `Schedule is already ${existing.status.toLowerCase()}.` });
    }

    const updated = await txn(async (tx) => {
      await tx.fin_accrual_lines.updateMany({
        where: { schedule_id: id, status: 'PENDING' },
        data: { status: 'CANCELLED', last_error: null },
      });
      return tx.fin_accrual_schedules.update({
        where: { id },
        data: {
          status: 'TERMINATED',
          terminated_by: userId,
          terminated_at: new Date(),
          termination_reason: reason,
        },
        include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
      });
    });

    res.json({ data: serializeSchedule(updated, new Date().toISOString().slice(0, 10)) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'Failed to terminate accrual schedule' });
  }
});

// Edit remaining unposted entries (and optional schedule accounts/cost-centre/description)
router.patch('/:id', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const id = String(req.params.id);
    const b = req.body || {};
    const existing = await prisma.fin_accrual_schedules.findFirst({
      where: { id },
      include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
    });
    if (!existing) return res.status(404).json({ error: 'Accrual schedule not found.' });
    if (existing.status === 'TERMINATED' || existing.status === 'COMPLETED') {
      return res.status(409).json({ error: `Cannot edit a ${existing.status.toLowerCase()} accrual schedule.` });
    }

    const pendingExisting = existing.fin_accrual_lines.filter((l) => l.status === 'PENDING');
    if (pendingExisting.length === 0) {
      return res.status(409).json({ error: 'There are no remaining unposted entries to edit.' });
    }

    const accounts =
      b.debit_account_code || b.credit_account_code
        ? await resolveActiveCoaAccounts(
            b.debit_account_code || existing.debit_account_code,
            b.credit_account_code || existing.credit_account_code,
          )
        : {
            debit_account_code: existing.debit_account_code,
            debit_account_name: existing.debit_account_name,
            credit_account_code: existing.credit_account_code,
            credit_account_name: existing.credit_account_name,
          };

    const hasDimUpdate = b.property_id !== undefined || b.cost_center_id !== undefined || b.cost_center_label !== undefined;
    const dim = hasDimUpdate
      ? await resolveTargetDimension({
          property_id: b.property_id,
          cost_center_id: b.cost_center_id,
          cost_center_label: b.cost_center_label,
        })
      : {
          propertyId: existing.property_id,
          propertyName: existing.property_name,
          costCenterId: existing.cost_center_id,
          costCenterLabel: existing.cost_center_label,
        };

    const postedSum = money(
      existing.fin_accrual_lines
        .filter((l) => l.status === 'POSTED')
        .reduce((s, l) => s + Number(l.amount || 0), 0),
    );

    // Build validated updates for unposted lines
    const incomingLines: any[] | null = Array.isArray(b.lines) ? b.lines : null;
    const pendingById = new Map(pendingExisting.map((l) => [l.id, l]));
    const validatedUpdates: Array<{ id: string; posting_date: string; amount: number; description: string }> = [];

    if (incomingLines) {
      for (const item of incomingLines) {
        const lineId = String(item.id || '');
        const target = pendingById.get(lineId);
        if (!target) continue; // Ignore posted/cancelled lines; they are immutable
        const postingDate = parseIsoDateParts(item.posting_date || toYmd(target.posting_date)).iso;
        const amount = money(item.amount);
        if (!(amount > 0)) throw new HttpError(400, `Installment #${target.line_number} amount must be greater than zero.`);
        const desc = String(item.description || '').trim();
        if (!desc) throw new HttpError(400, `Installment #${target.line_number} description cannot be empty.`);
        validatedUpdates.push({ id: lineId, posting_date: postingDate, amount, description: desc });
      }
    }

    const updated = await txn(async (tx) => {
      for (const u of validatedUpdates) {
        await tx.fin_accrual_lines.update({
          where: { id: u.id },
          data: {
            posting_date: new Date(`${u.posting_date}T00:00:00.000Z`),
            amount: u.amount,
            description: u.description,
            last_error: null,
          },
        });
      }

      const freshLines = await tx.fin_accrual_lines.findMany({
        where: { schedule_id: id, status: 'PENDING' },
      });
      const pendingSum = money(freshLines.reduce((s, l) => s + Number(l.amount || 0), 0));
      const newTotalAmount = money(postedSum + pendingSum);

      return tx.fin_accrual_schedules.update({
        where: { id },
        data: {
          debit_account_code: accounts.debit_account_code,
          debit_account_name: accounts.debit_account_name,
          credit_account_code: accounts.credit_account_code,
          credit_account_name: accounts.credit_account_name,
          description: b.description !== undefined ? String(b.description).trim() || existing.description : existing.description,
          property_id: dim.propertyId,
          property_name: dim.propertyName,
          cost_center_id: dim.costCenterId,
          cost_center_label: dim.costCenterLabel,
          total_amount: newTotalAmount,
          // Edited unposted entries require re-approval before posting
          approval_status: 'PENDING_APPROVAL',
          approved_by: null,
          approved_at: null,
        },
        include: { fin_accrual_lines: { orderBy: { line_number: 'asc' } } },
      });
    });

    res.json({
      data: serializeSchedule(updated, new Date().toISOString().slice(0, 10)),
      requires_reapproval: true,
    });
  } catch (e: any) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    res.status(400).json({ error: e?.message || 'Failed to update accrual schedule' });
  }
});

// Manual "Post Due Accruals" action
router.post('/post-due', async (req: Request, res: Response) => {
  if (!assertAccrualAccess(req, res)) return;
  try {
    const b = req.body || {};
    const asOfYmd = b.as_of_date
      ? parseIsoDateParts(b.as_of_date).iso
      : new Date().toISOString().slice(0, 10);
    const scheduleIdFilter = b.schedule_id ? String(b.schedule_id).trim() : null;
    const lineIdsFilter: string[] | null = Array.isArray(b.line_ids) && b.line_ids.length
      ? b.line_ids.map((x: any) => String(x))
      : null;
    const userId = (req as any).user?.id ? String((req as any).user.id) : null;

    const whereSchedule: any = {
      status: 'ACTIVE',
      approval_status: 'APPROVED',
    };
    if (scheduleIdFilter) whereSchedule.id = scheduleIdFilter;

    const schedules = await prisma.fin_accrual_schedules.findMany({
      where: whereSchedule,
      include: {
        fin_accrual_lines: {
          where: {
            status: 'PENDING',
            posting_date: { lte: new Date(`${asOfYmd}T23:59:59.999Z`) },
            ...(lineIdsFilter ? { id: { in: lineIdsFilter } } : {}),
          },
          orderBy: [{ posting_date: 'asc' }, { line_number: 'asc' }],
        },
      },
    });

    const dueItems: Array<{ schedule: any; line: any }> = [];
    for (const s of schedules) {
      for (const l of s.fin_accrual_lines) {
        dueItems.push({ schedule: s, line: l });
      }
    }
    dueItems.sort((a, bItem) => {
      const da = toYmd(a.line.posting_date);
      const db = toYmd(bItem.line.posting_date);
      if (da !== db) return da.localeCompare(db);
      return a.line.line_number - bItem.line.line_number;
    });

    if (dueItems.length === 0) {
      return res.json({
        data: {
          as_of_date: asOfYmd,
          due_count: 0,
          posted_count: 0,
          failed_count: 0,
          posted: [],
          errors: [],
        },
      });
    }

    const posted: Array<{ line_id: string; accrual_number: string; period_label: string; posting_date: string; amount: number; voucher_number: string }> = [];
    const errors: Array<{ line_id: string; accrual_number: string; period_label: string; posting_date: string; error: string }> = [];
    const touchedScheduleIds = new Set<string>();

    for (const { schedule, line } of dueItems) {
      const postingDate = toYmd(line.posting_date);
      const amount = money(line.amount);
      try {
        const result = await txn(async (tx) => {
          const [resPost] = await postManualVoucher(
            {
              voucher_date: postingDate,
              voucher_type: 'Journal',
              description: line.description,
              source_type: 'ACCRUAL_SCHEDULE',
              source_id: schedule.id,
              property_id: schedule.property_id || null,
              cost_center_id: schedule.cost_center_id || null,
              created_by: userId,
              idempotency_key: `ACCRUAL|${schedule.id}|LINE|${line.id}`,
              lines: [
                {
                  account_code: schedule.debit_account_code,
                  debit: amount,
                  credit: 0,
                  description: line.description,
                  property_id: schedule.property_id || null,
                  cost_center_id: schedule.cost_center_id || null,
                },
                {
                  account_code: schedule.credit_account_code,
                  debit: 0,
                  credit: amount,
                  description: line.description,
                  property_id: schedule.property_id || null,
                  cost_center_id: schedule.cost_center_id || null,
                },
              ],
            },
            tx,
          );

          await tx.fin_accrual_lines.update({
            where: { id: line.id },
            data: {
              status: 'POSTED',
              voucher_id: resPost.voucher_id,
              voucher_number: resPost.voucher_number,
              posted_at: new Date(),
              posted_by: userId,
              last_error: null,
            },
          });

          return resPost;
        });

        touchedScheduleIds.add(schedule.id);
        posted.push({
          line_id: line.id,
          accrual_number: schedule.accrual_number,
          period_label: line.period_label,
          posting_date: postingDate,
          amount,
          voucher_number: result.voucher_number,
        });
      } catch (err: any) {
        const msg = err?.message || 'Failed to post accrual line';
        await prisma.fin_accrual_lines.update({
          where: { id: line.id },
          data: { last_error: msg },
        });
        errors.push({
          line_id: line.id,
          accrual_number: schedule.accrual_number,
          period_label: line.period_label,
          posting_date: postingDate,
          error: msg,
        });
      }
    }

    // Mark schedules COMPLETED when no PENDING lines remain
    for (const sId of touchedScheduleIds) {
      const remaining = await prisma.fin_accrual_lines.count({
        where: { schedule_id: sId, status: 'PENDING' },
      });
      if (remaining === 0) {
        await prisma.fin_accrual_schedules.updateMany({
          where: { id: sId, status: 'ACTIVE' },
          data: { status: 'COMPLETED' },
        });
      }
    }

    res.json({
      data: {
        as_of_date: asOfYmd,
        due_count: dueItems.length,
        posted_count: posted.length,
        failed_count: errors.length,
        posted,
        errors,
      },
    });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Failed to post due accruals' });
  }
});

export default router;
