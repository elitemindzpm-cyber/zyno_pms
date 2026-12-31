// server/routes/procurement.ts
import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { tenantMiddleware, parsePagination, paginatedResponse } from '../lib/middleware';
import { dbAllowed } from '../lib/db-policy';
import { sendDbError } from '../lib/errors';
import { createPurchaseOrder, createShipment, receiveGoods } from '../services/procurement-flow';
import { listGoodsReturns, goodsReturnContext, returnGoods } from '../services/goods-return';

const router = Router();
router.use(tenantMiddleware);

// Purchase Requests
router.get('/purchase-requests', async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).tenantId;
    const { skip, take, page, limit } = parsePagination(req);
    const status = req.query.status as string;
    const where: any = { tenant_id: tenantId };
    if (status) where.status = status;
    const [data, total] = await Promise.all([
      prisma.proc_purchase_requests.findMany({ where, skip, take, orderBy: { created_at: 'desc' }, include: { proc_purchase_request_lines: true } }),
      prisma.proc_purchase_requests.count({ where }),
    ]);
    res.json(paginatedResponse(data, total, page, limit));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Purchase Orders
router.get('/purchase-orders', async (req: Request, res: Response) => {
  try {
    const { skip, take, page, limit } = parsePagination(req);
    const [data, total] = await Promise.all([
      prisma.proc_purchase_orders.findMany({ skip, take, orderBy: { po_date: 'desc' }, include: { proc_purchase_order_lines: true } }),
      prisma.proc_purchase_orders.count(),
    ]);
    res.json(paginatedResponse(data, total, page, limit));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Vendors
router.get('/vendors', async (_req: Request, res: Response) => {
  try {
    const data = await prisma.fin_vendors.findMany();
    res.json({ data });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// RFX
router.get('/rfx', async (req: Request, res: Response) => {
  try {
    const { skip, take, page, limit } = parsePagination(req);
    const [data, total] = await Promise.all([
      prisma.proc_rfx.findMany({ skip, take, orderBy: { issue_date: 'desc' } }),
      prisma.proc_rfx.count(),
    ]);
    res.json(paginatedResponse(data, total, page, limit));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// GRN
router.get('/goods-receipts', async (req: Request, res: Response) => {
  try {
    const { skip, take, page, limit } = parsePagination(req);
    const [data, total] = await Promise.all([
      prisma.proc_goods_receipts.findMany({ skip, take }),
      prisma.proc_goods_receipts.count(),
    ]);
    res.json(paginatedResponse(data, total, page, limit));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── Purchase cycle actions ───────────────────────────────────────────────────────
const mayWrite = (req: Request, res: Response, tables: string[], what: string) => {
  const role = (req as any).user?.role as string | undefined;
  if (tables.every((t) => dbAllowed(role, t, 'write'))) return true;
  res.status(403).json({ error: `Not authorized to ${what}` });
  return false;
};

router.post('/orders', async (req: Request, res: Response) => {
  if (!mayWrite(req, res, ['proc_purchase_orders'], 'issue purchase orders')) return;
  try { res.status(201).json({ data: await createPurchaseOrder(req.body || {}) }); }
  catch (e: any) { sendDbError(res, e, 'procurement:order'); }
});

router.post('/shipments', async (req: Request, res: Response) => {
  if (!mayWrite(req, res, ['proc_shipments'], 'record shipments')) return;
  try { res.status(201).json({ data: await createShipment(req.body || {}) }); }
  catch (e: any) { sendDbError(res, e, 'procurement:shipment'); }
});

// A receipt also posts to the ledger, so it needs posting rights as well (the same rule the ledger already applies).
router.post('/receipts', async (req: Request, res: Response) => {
  if (!mayWrite(req, res, ['proc_goods_receipts', 'fin_vouchers'], 'receive goods and post them to the ledger')) return;
  try { res.status(201).json({ data: await receiveGoods(req.body || {}, (req as any).user?.id ?? null) }); }
  catch (e: any) { sendDbError(res, e, 'procurement:receipt'); }
});

// Goods returns. A return posts to the ledger, so it needs the same rights as a receipt.
router.get('/returns', async (req: Request, res: Response) => {
  if (!dbAllowed((req as any).user?.role, 'proc_goods_receipts', 'read')) return res.status(403).json({ error: 'Not authorized to view goods returns' });
  try { res.json({ data: await listGoodsReturns() }); }
  catch (e: any) { sendDbError(res, e, 'procurement:returns'); }
});

router.get('/returns/context/:grnId', async (req: Request, res: Response) => {
  if (!mayWrite(req, res, ['proc_goods_receipts', 'fin_vouchers'], 'return goods and post them to the ledger')) return;
  try { res.json({ data: await goodsReturnContext(String(req.params.grnId)) }); }
  catch (e: any) { sendDbError(res, e, 'procurement:return-context'); }
});

router.post('/returns', async (req: Request, res: Response) => {
  if (!mayWrite(req, res, ['proc_goods_receipts', 'fin_vouchers'], 'return goods and post them to the ledger')) return;
  try { res.status(201).json({ data: await returnGoods(req.body || {}, (req as any).user?.id ?? null) }); }
  catch (e: any) { sendDbError(res, e, 'procurement:return'); }
});

export default router;
