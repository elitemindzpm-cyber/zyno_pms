// server/index.ts
// PMS MySQL Backend API Server - Express + Prisma ORM
// Provides REST endpoints for all 151 tables with tenant isolation

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

import { assertRequiredConfig } from './lib/config';
import { requestLog } from './lib/request-log';
import prisma from './lib/prisma';

// Refuse to start without required secrets (see server/lib/config.ts).
assertRequiredConfig();

process.on('unhandledRejection', (reason) => {
  console.error(JSON.stringify({
    t: new Date().toISOString(), level: 'error', event: 'unhandledRejection',
    message: String((reason as any)?.message ?? reason).slice(0, 300),
  }));
});

const app = express();
const PORT = process.env.API_PORT || 3002;

// Database BigInt ids (for example fin_pdc_register.id) are sent as strings, since JSON has no BigInt.
app.set('json replacer', (_key: string, value: unknown) => (typeof value === 'bigint' ? value.toString() : value));

// Credentials (session cookie) require an explicit origin allowlist, not "*".
const CORS_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:8080,http://127.0.0.1:8080,http://localhost:8081,http://127.0.0.1:8081,http://localhost:3000,http://localhost:5173')
  .split(',').map((o) => o.trim());
// Local production preview (vite preview) is served from port 4173.
for (const o of ['http://localhost:4173', 'http://127.0.0.1:4173']) {
  if (!CORS_ORIGINS.includes(o)) CORS_ORIGINS.push(o);
}
const corsOptions: cors.CorsOptions = {
  origin: (origin, cb) => cb(null, !origin || CORS_ORIGINS.includes(origin)),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Tenant-Id'],
};
app.use(cors(corsOptions));
app.options('/{*splat}', cors(corsOptions));
app.use(express.json({ limit: '25mb' }));
app.use(requestLog);

// Health check for uptime monitors. Public, and it reveals nothing about the database beyond up or down.
app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', db: 'up', uptime_s: Math.round(process.uptime()) });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'down' });
  }
});

// Every /api route (except login/session/logout) needs a valid session.
import { requireSession } from './lib/require-session';
import { tenantPolicy } from './lib/tenant-policy';
import { tenantContext } from './lib/tenant-context';
import paymentsRouter from './routes/payments';
import documentsRouter from './routes/documents';
import leaseDocsRouter from './routes/lease-docs';
import featuresRouter from './routes/features';
import { startScheduler } from './services/scheduler';
import { userAccessPolicy } from './lib/user-access';
import { accessRouter, workflowsRouter } from './routes/access';
// Routes match "/API/..." too, but the session and tenant checks below look for "/api/", so other spellings are refused.
app.use((req, res, next) => {
  if (/^\/api(\/|$)/i.test(req.path) && !/^\/api(\/|$)/.test(req.path)) return res.status(404).json({ error: 'Not found' });
  return next();
});
app.use(requireSession);
// Scope every Prisma query in this request to the session's tenant (see lib/prisma.ts).
app.use(tenantContext);
// Tenants may call only the endpoints in tenant-policy.ts; everything else answers 403.
app.use(tenantPolicy);
// Users limited by an administrator (user-based access) cannot change data of modules they were not given.
app.use(userAccessPolicy);
app.use('/api/access', accessRouter);
app.use('/api/workflows', workflowsRouter);
app.use(documentsRouter);
app.use(leaseDocsRouter);
app.use('/api/payments', paymentsRouter);
app.use(featuresRouter);

// ─── Route modules ───────────────────────────────────────────────────────────
import propertiesRouter   from './routes/properties';
import unitsRouter        from './routes/units';
import leasesRouter       from './routes/leases';
import customersRouter    from './routes/customers';
import reservationsRouter from './routes/reservations';
import accountingRouter   from './routes/accounting';
import financeRouter      from './routes/finance';
import hrmsRouter         from './routes/hrms';
import procurementRouter  from './routes/procurement';
import maintenanceRouter  from './routes/maintenance';
import mastersRouter      from './routes/masters';
import authRouter         from './routes/auth';
import dbRouter           from './routes/db';
import kvRouter           from './routes/kv';
import portalRouter       from './routes/portal';
import periodLocksRouter  from './routes/period-locks';

// ─── API Routes ──────────────────────────────────────────────────────────────
app.use('/api/properties',   propertiesRouter);
app.use('/api/units',        unitsRouter);
app.use('/api/leases',       leasesRouter);
app.use('/api/customers',    customersRouter);
app.use('/api/reservations', reservationsRouter);
app.use('/api/accounting',   accountingRouter);
app.use('/api/finance',      financeRouter);
app.use('/api/hrms',         hrmsRouter);
app.use('/api/procurement',  procurementRouter);
app.use('/api/maintenance',  maintenanceRouter);
app.use('/api/masters',      mastersRouter);
app.use('/api/auth',         authRouter);
app.use('/api/db',           dbRouter);
app.use('/api/kv',           kvRouter);
app.use('/api/portal',       portalRouter);
app.use('/api/period-locks', periodLocksRouter);

// Open the database connections and touch the biggest tables right after start, so the first screen a user opens after a
// restart does not pay for cold connections (it took about 90 s instead of about 12 s).
async function warmUpDatabase() {
  const started = Date.now();
  try {
    const conns = Math.min(Number(process.env.DB_CONNECTION_LIMIT || 20), 10);
    await Promise.all(Array.from({ length: conns }, () => prisma.$queryRaw`SELECT 1`));
    await Promise.all([
      prisma.$queryRaw`SELECT COUNT(*) FROM fin_pdc_register`,
      prisma.$queryRaw`SELECT COUNT(*) FROM fin_vouchers`,
      prisma.$queryRaw`SELECT COUNT(*) FROM fin_voucher_lines`,
      prisma.$queryRaw`SELECT COUNT(*) FROM units`,
      prisma.$queryRaw`SELECT COUNT(*) FROM customers`,
      prisma.$queryRaw`SELECT COUNT(*) FROM leases`,
    ]);
    console.log(`Database warm-up finished in ${Date.now() - started} ms`);
  } catch (e: any) {
    console.warn('Database warm-up skipped:', String(e?.message ?? e).slice(0, 200));
  }
}

app.listen(PORT, () => {
  console.log(`PMS API server running on port ${PORT}`);
  startScheduler();
  void warmUpDatabase();
});

export default app;
