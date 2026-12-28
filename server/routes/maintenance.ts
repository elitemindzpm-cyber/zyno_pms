// server/routes/maintenance.ts
import { Router, Request, Response } from 'express';
import { tenantMiddleware } from '../lib/middleware';
import { ADMIN_ROLES, dbAllowed } from '../lib/db-policy';
import { sendDbError } from '../lib/errors';
import { closeWorkOrder, createRequest, decideRequests, listRequests, releaseRequests, storeItems } from '../services/material-requests';

const router = Router();
router.use(tenantMiddleware);

const userOf = (req: Request): string => {
  const claims = (req as any).user || {};
  return String(claims.name || claims.email || claims.sub || '');
};
const handle = (allowed: (role: string) => boolean, run: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  if (!role || !allowed(role)) return res.status(403).json({ error: 'Not authorized for this action' });
  try { res.json({ data: await run(req) }); }
  catch (e: any) { sendDbError(res, e, 'maintenance:materials'); }
};
const staff = (role: string) => dbAllowed(role, 'maintenance_work_orders', 'write');
const admin = (role: string) => ADMIN_ROLES.includes(role);
const storekeeper = (role: string) => dbAllowed(role, 'material_usage', 'write');

router.get('/material-requests', handle(staff, (req) => listRequests(String(req.query.work_order || '') || undefined)));
router.get('/store-items', handle(staff, () => storeItems()));
router.post('/material-requests', handle(staff, (req) => createRequest(req.body || {}, userOf(req))));
router.post('/material-requests/approve', handle(admin, (req) => decideRequests(req.body?.ids, 'APPROVED', userOf(req))));
router.post('/material-requests/reject', handle(admin, (req) => decideRequests(req.body?.ids, 'REJECTED', userOf(req))));
router.post('/material-requests/cancel', handle(staff, (req) => decideRequests(req.body?.ids, 'CANCELLED', userOf(req))));
router.post('/material-requests/release', handle(storekeeper, (req) => releaseRequests(req.body?.ids, userOf(req))));
router.post('/work-orders/:no/close', handle(staff, (req) => closeWorkOrder(String(req.params.no))));

export default router;
