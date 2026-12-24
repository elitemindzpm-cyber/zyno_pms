// server/routes/period-locks.ts
// Department-wise period closing: list, close, ask for a reopen, reopen, and name the department heads.
import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { HttpError, sendDbError } from '../lib/errors';
import { ADMIN_ROLES } from '../lib/db-policy';
import { PERIOD_MODULES, MODULE_LABEL, isMissingTable, type PeriodModule } from '../lib/module-periods';

const router = Router();
const db = prisma as any;
const claims = (req: Request) => (req as any).user as { sub: string; role: string; email?: string };
const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();

async function optional<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try { return await run(); } catch (e) { if (isMissingTable(e)) return fallback; throw e; }
}
const heads = (): Promise<any[]> => optional(() => (db.module_period_heads ? db.module_period_heads.findMany() : Promise.resolve([])), []);

async function rights(req: Request) {
  const c = claims(req);
  const rows = await heads();
  const isHead = (m: PeriodModule) => rows.some((h) => h.module === m && norm(h.head_email) !== '' && norm(h.head_email) === norm(c.email));
  return {
    heads: rows,
    canReopen: (m: PeriodModule) => c.role === 'SUPER_ADMIN' || isHead(m),
    canClose: (m: PeriodModule) => ADMIN_ROLES.includes(c.role) || isHead(m) || (m === 'FINANCE' && c.role === 'FINANCE'),
  };
}

function target(req: Request): { module: PeriodModule; year: number; month: number } {
  const module = String(req.body?.module || '').toUpperCase() as PeriodModule;
  const year = Number(req.body?.year), month = Number(req.body?.month);
  if (!PERIOD_MODULES.includes(module)) throw new HttpError(400, 'Unknown department');
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) throw new HttpError(400, 'A valid year and month are required');
  return { module, year, month };
}

function requireStorage() {
  if (!db.module_period_locks) throw new HttpError(503, 'Department-wise closing is not set up in the database yet. Apply the 2026-12-23-module-period-locks migration.');
}

async function save(t: { module: PeriodModule; year: number; month: number }, data: Record<string, any>) {
  requireStorage();
  try {
    const row = await db.module_period_locks.findFirst({ where: t });
    if (row) return await db.module_period_locks.update({ where: { id: row.id }, data });
    return await db.module_period_locks.create({ data: { ...t, ...data } });
  } catch (e) {
    if (isMissingTable(e)) throw new HttpError(503, 'Department-wise closing is not set up in the database yet. Apply the 2026-12-23-module-period-locks migration.');
    throw e;
  }
}

async function setFinance(year: number, month: number, status: 'Open' | 'Closed') {
  const r = await prisma.fin_posting_periods.updateMany({ where: { year: String(year), month }, data: { status } });
  if (!r.count) throw new HttpError(404, `Posting period ${year}-${String(month).padStart(2, '0')} does not exist. Add it first.`);
}

router.get('/', async (req: Request, res: Response) => {
  try {
    const r = await rights(req);
    const [locks, finance] = await Promise.all([
      optional<any[]>(() => (db.module_period_locks ? db.module_period_locks.findMany() : Promise.resolve([])), []),
      prisma.fin_posting_periods.findMany(),
    ]);
    res.json({ data: {
      locks, finance,
      heads: Object.fromEntries(r.heads.map((h) => [h.module, h.head_email])),
      can_close: PERIOD_MODULES.filter(r.canClose),
      can_reopen: PERIOD_MODULES.filter(r.canReopen),
      can_set_heads: claims(req).role === 'SUPER_ADMIN',
    } });
  } catch (e: any) { sendDbError(res, e, 'period-locks.list'); }
});

router.post('/close', async (req: Request, res: Response) => {
  try {
    const t = target(req);
    if (!(await rights(req)).canClose(t.module)) throw new HttpError(403, `Only an admin or the ${MODULE_LABEL[t.module]} department head can close this period`);
    if (t.module === 'FINANCE') await setFinance(t.year, t.month, 'Closed');
    // For Finance this row only keeps who closed it, so it must not stop the close itself.
    const stamp = { status: 'Closed', closed_by: claims(req).email ?? claims(req).sub, closed_at: new Date(), reopen_requested_by: null, reopen_requested_at: null, reopen_reason: null };
    await save(t, stamp).catch((e) => { if (t.module !== 'FINANCE') throw e; });
    res.json({ data: { ...t, status: 'Closed' } });
  } catch (e: any) { sendDbError(res, e, 'period-locks.close'); }
});

router.post('/request-reopen', async (req: Request, res: Response) => {
  try {
    const t = target(req);
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (!reason) throw new HttpError(400, 'Give the reason for reopening');
    if (t.module === 'FINANCE') {
      const p = await prisma.fin_posting_periods.findFirst({ where: { year: String(t.year), month: t.month } });
      if (p?.status !== 'Closed') throw new HttpError(409, 'This period is not closed');
    } else {
      requireStorage();
      const row = await optional<any>(() => db.module_period_locks.findFirst({ where: t }), null);
      if (row?.status !== 'Closed') throw new HttpError(409, 'This period is not closed');
    }
    await save(t, { status: 'Closed', reopen_requested_by: claims(req).email ?? claims(req).sub, reopen_requested_at: new Date(), reopen_reason: reason });
    res.json({ data: { ...t, requested: true } });
  } catch (e: any) { sendDbError(res, e, 'period-locks.request'); }
});

router.post('/reopen', async (req: Request, res: Response) => {
  try {
    const t = target(req);
    if (!(await rights(req)).canReopen(t.module)) throw new HttpError(403, `Only a super admin or the ${MODULE_LABEL[t.module]} department head can reopen this period`);
    if (t.module === 'FINANCE') await setFinance(t.year, t.month, 'Open');
    const stamp = { status: 'Open', reopened_by: claims(req).email ?? claims(req).sub, reopened_at: new Date(), reopen_requested_by: null, reopen_requested_at: null };
    await save(t, stamp).catch((e) => { if (t.module !== 'FINANCE') throw e; });
    res.json({ data: { ...t, status: 'Open' } });
  } catch (e: any) { sendDbError(res, e, 'period-locks.reopen'); }
});

router.put('/heads', async (req: Request, res: Response) => {
  try {
    if (claims(req).role !== 'SUPER_ADMIN') throw new HttpError(403, 'Only a super admin can name department heads');
    const module = String(req.body?.module || '').toUpperCase() as PeriodModule;
    if (!PERIOD_MODULES.includes(module)) throw new HttpError(400, 'Unknown department');
    const head_email = norm(req.body?.head_email);
    if (head_email && !(await prisma.users.findFirst({ where: { email: head_email }, select: { id: true } }))) throw new HttpError(404, `No user signs in with ${head_email}`);
    requireStorage();
    const row = await db.module_period_heads.findFirst({ where: { module } });
    if (row) await db.module_period_heads.update({ where: { id: row.id }, data: { head_email } });
    else await db.module_period_heads.create({ data: { module, head_email } });
    res.json({ data: { module, head_email } });
  } catch (e: any) {
    if (isMissingTable(e)) return res.status(503).json({ error: 'Apply the 2026-12-23-module-period-locks migration first.' });
    sendDbError(res, e, 'period-locks.heads');
  }
});

export default router;
