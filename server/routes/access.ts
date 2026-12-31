// server/routes/access.ts
// /api/access     user-based menu access: what the signed-in user may open, and the administrator's settings.
// /api/workflows  approval workflows, and approving or rejecting a document through them.
import { Router, Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { HttpError, sendDbError } from '../lib/errors';
import { ADMIN_ROLES, STAFF_ROLES } from '../lib/db-policy';
import { allowedKeysFor, forgetUserAccess, isMissingTable, parseKeys } from '../lib/user-access';
import { isHeldType, HELD_TYPES } from '../lib/approval-rules';
import { cancelHeld, decideHeld, listHeld } from '../services/held-approvals';
import {
  APPROVER_ROLES, approvalHistory, approvalState, decide, deleteWorkflow, documentType, listWorkflows, saveWorkflow, staffUsers,
  type Claims,
} from '../services/workflows';

const claimsOf = (req: Request) => (req as any).user as Claims;
const NOT_READY = 'This feature is not set up in the database yet. Apply the migration 20261231000000_user_access_and_workflows and 20261231120000_approval_held.';

const handle = (context: string, fn: (req: Request) => Promise<any>) => async (req: Request, res: Response) => {
  try {
    res.json({ data: await fn(req) });
  } catch (e: any) {
    if (isMissingTable(e)) return res.status(503).json({ data: null, error: NOT_READY });
    return sendDbError(res, e, context);
  }
};
const only = (roles: string[]) => (req: Request, res: Response, next: NextFunction) => {
  if (roles.includes(claimsOf(req)?.role)) return next();
  return res.status(403).json({ data: null, error: 'INSUFFICIENT_PERMISSIONS' });
};

async function audit(req: Request, resource: string, action: string, details: unknown) {
  const c = claimsOf(req);
  try {
    await prisma.security_audit_logs.create({
      data: { event_type: 'ACCESS_CONTROL', user_id: c.sub, user_role: c.role, resource, action, details: JSON.stringify(details) },
    });
  } catch (e: any) {
    console.error('[access audit]', e?.message);
  }
}

// ── User access ──────────────────────────────────────────────────────────────
export const accessRouter = Router();

accessRouter.get('/me', handle('access.me', async (req) => {
  const c = claimsOf(req);
  return { allowed_keys: await allowedKeysFor(c.sub, c.role) };
}));

accessRouter.get('/users', only(ADMIN_ROLES), handle('access.users', async () => {
  const [users, rows] = await Promise.all([
    staffUsers(),
    prisma.user_access_rights.findMany({ select: { user_id: true, allowed_keys: true } }),
  ]);
  const keys = new Map(rows.map((r) => [r.user_id, parseKeys(r.allowed_keys)]));
  return users.map((u) => ({ ...u, allowed_keys: keys.get(u.id) ?? null, can_approve: APPROVER_ROLES.includes(u.role) }));
}));

// allowed_keys: a list limits the user to those menu items; null returns the user to everything the role allows.
accessRouter.put('/users/:id', only(ADMIN_ROLES), handle('access.save', async (req) => {
  const c = claimsOf(req);
  const id = String(req.params.id);
  if (id === c.sub) throw new HttpError(403, 'You cannot change your own access');
  const target = (await staffUsers()).find((u) => u.id === id);
  if (!target) throw new HttpError(404, 'User not found');
  if (target.role === 'SUPER_ADMIN') throw new HttpError(400, 'A super administrator always has full access');
  const input = req.body?.allowed_keys;
  if (input !== null && !Array.isArray(input)) throw new HttpError(400, 'allowed_keys must be a list, or null for full role access');

  if (input === null) {
    await prisma.user_access_rights.deleteMany({ where: { user_id: id } });
  } else {
    const keys = [...new Set<string>(input.map(String))];
    if (keys.length > 1000 || keys.some((k) => k.length > 200 || !k.startsWith('/'))) throw new HttpError(400, 'Invalid menu item in the list');
    const data = { allowed_keys: JSON.stringify(keys), updated_by: c.sub, updated_at: new Date() };
    await prisma.user_access_rights.upsert({ where: { user_id: id }, create: { user_id: id, ...data }, update: data });
  }
  forgetUserAccess(id);
  await audit(req, `user:${id}`, input === null ? 'user_access_reset' : 'user_access_saved', { user: target.email, allowed_keys: input });
  return { allowed_keys: input };
}));

// ── Workflows ────────────────────────────────────────────────────────────────
export const workflowsRouter = Router();

workflowsRouter.get('/', only(ADMIN_ROLES), handle('workflows.list', () => listWorkflows()));
workflowsRouter.post('/', only(ADMIN_ROLES), handle('workflows.create', async (req) => {
  const wf = await saveWorkflow(null, req.body, claimsOf(req).sub);
  await audit(req, `workflow:${wf.id}`, 'workflow_created', wf);
  return wf;
}));
workflowsRouter.put('/:id', only(ADMIN_ROLES), handle('workflows.save', async (req) => {
  const wf = await saveWorkflow(String(req.params.id), req.body, claimsOf(req).sub);
  await audit(req, `workflow:${wf.id}`, 'workflow_saved', wf);
  return wf;
}));
workflowsRouter.delete('/:id', only(ADMIN_ROLES), handle('workflows.delete', async (req) => {
  await deleteWorkflow(String(req.params.id));
  await audit(req, `workflow:${req.params.id}`, 'workflow_deleted', {});
  return { deleted: true };
}));

// Supplier invoices, supplier payments and leases waiting for approval. ?types=LEASE,SUPPLIER_PAYMENT narrows the list.
workflowsRouter.get('/held', only(STAFF_ROLES), handle('workflows.held', async (req) => {
  const wanted = String(req.query.types ?? '').split(',').filter(Boolean);
  return listHeld(HELD_TYPES.filter((t) => !wanted.length || wanted.includes(t)), claimsOf(req), (req as any).userAreas);
}));
workflowsRouter.post('/held/:id/cancel', only(STAFF_ROLES), handle('workflows.cancel', async (req) => cancelHeld(String(req.params.id), claimsOf(req))));

workflowsRouter.get('/documents/:type', only(STAFF_ROLES), handle('workflows.state', async (req) => {
  const type = documentType(req.params.type);
  if (isHeldType(type)) throw new HttpError(400, 'Use /api/workflows/held for this document type');
  return approvalState(type, claimsOf(req));
}));
workflowsRouter.get('/documents/:type/:id/history', only(STAFF_ROLES), handle('workflows.history', async (req) =>
  approvalHistory(documentType(req.params.type), String(req.params.id))));
workflowsRouter.post('/documents/:type/:id/:action', only(STAFF_ROLES), handle('workflows.decide', async (req) => {
  const action = String(req.params.action);
  if (action !== 'approve' && action !== 'reject') throw new HttpError(404, 'Unknown action');
  const type = documentType(req.params.type), id = String(req.params.id), decision = action === 'approve' ? 'APPROVED' as const : 'REJECTED' as const;
  return isHeldType(type)
    ? decideHeld(type, id, decision, claimsOf(req), req.body?.comment, req.body?.entry_date, (req as any).userAreas)
    : decide(type, id, decision, claimsOf(req), req.body?.comment);
}));
