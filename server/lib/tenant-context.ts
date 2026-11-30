// server/lib/tenant-context.ts
// Carries the request's tenant to the Prisma layer so every query is scoped without each route passing it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { Request, Response, NextFunction } from 'express';

export const tenantStore = new AsyncLocalStorage<{ tenantId: string }>();

export function currentTenantId(): string | undefined {
  return tenantStore.getStore()?.tenantId;
}

/** Mount after requireSession: it has already set x-tenant-id from the session (never from the client). */
export function tenantContext(req: Request, _res: Response, next: NextFunction) {
  const tenantId = (req as any).user ? String(req.headers['x-tenant-id'] || '') : '';
  if (!tenantId) return next();
  tenantStore.run({ tenantId }, next);
}
