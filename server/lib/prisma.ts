// server/lib/prisma.ts
// Singleton Prisma client instance with connection pooling

import { PrismaClient } from '@prisma/client';

import { currentTenantId } from './tenant-context';
import { TENANT_SCOPED_MODELS, TENANT_STAMP_ONLY_MODELS } from './tenant-scoped-models';

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

const FILTERED_OPS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy', 'updateMany', 'deleteMany']);
const UNIQUE_OPS = new Set(['findUnique', 'findUniqueOrThrow', 'update', 'delete']);

/**
 * Multi-tenant isolation. Inside a request with a tenant, every query on a tenant-scoped model is filtered to
 * that tenant and every created row is stamped with it. Outside a request (scripts, startup) nothing changes.
 * Not covered: raw SQL ($queryRaw/$executeRaw) and rows reached through relation includes.
 */
function withTenantScope(client: PrismaClient) {
  return client.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }: any) {
          const tid = currentTenantId();
          if (!tid) return query(args);
          const scoped = TENANT_SCOPED_MODELS.has(model);
          if (!scoped && !TENANT_STAMP_ONLY_MODELS.has(model)) return query(args);
          const a: any = args ?? {};
          if (scoped && FILTERED_OPS.has(operation)) {
            a.where = a.where ? { AND: [a.where, { tenant_id: tid }] } : { tenant_id: tid };
          } else if (scoped && UNIQUE_OPS.has(operation)) {
            a.where = { ...a.where, tenant_id: tid };
          } else if (operation === 'create') {
            a.data = { tenant_id: tid, ...a.data };
          } else if (operation === 'createMany' || operation === 'createManyAndReturn') {
            const rows = Array.isArray(a.data) ? a.data : [a.data];
            a.data = rows.map((r: any) => ({ tenant_id: tid, ...r }));
          } else if (operation === 'upsert') {
            if (scoped) a.where = { ...a.where, tenant_id: tid };
            a.create = { tenant_id: tid, ...a.create };
          }
          return query(a);
        },
      },
    },
  }) as unknown as PrismaClient;
}

export const prisma =
  globalForPrisma.prisma ||
  withTenantScope(new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  }));

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

/**
 * Interactive transaction with a 20-second limit. The database is remote, so the default 5-second
 * limit is too short for multi-step postings. Use this instead of prisma.$transaction(...).
 */
export function txn<T>(fn: (tx: any) => Promise<T>): Promise<T> {
  return (prisma.$transaction as any)(fn, { timeout: 20000, maxWait: 10000 });
}

export default prisma;
