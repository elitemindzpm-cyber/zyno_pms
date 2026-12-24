// src/lib/api-client.ts
// REST API client bridging frontend to PMS Express/Prisma backend
// Drop-in companion to db.ts – replaces .from() data calls with fetch(/api/*)

import { isSaveRequest } from './save-request';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3002';

// Auth lives in an httpOnly cookie set by the server, so the page never reads the JWT.
// The tenant id is kept in memory only (restored from the session on every load).
const DEFAULT_TENANT_ID = 'a0000000-0000-0000-0000-000000000001';
let currentTenantId: string = (import.meta.env.VITE_TENANT_ID as string | undefined) || DEFAULT_TENANT_ID;

export function getTenantId(): string {
  return currentTenantId;
}

// The signed-in tenant's organisation record (name, CR, tax id, address...), delivered with the session.
let currentTenantOrg: Record<string, any> | null = null;
export function getTenantOrg(): Record<string, any> | null { return currentTenantOrg; }
export function setTenantOrg(org: Record<string, any> | null | undefined): void { currentTenantOrg = org ?? null; }

export function setTenantId(tenantId: string): void {
  currentTenantId = tenantId || DEFAULT_TENANT_ID;
}

// Saves in progress, for the full-page loader.
let pendingSaves = 0;
const saveListeners = new Set<() => void>();
const changePendingSaves = (by: number) => { pendingSaves += by; saveListeners.forEach((fn) => fn()); };
export const getPendingSaves = (): number => pendingSaves;
export function subscribePendingSaves(fn: () => void): () => void {
  saveListeners.add(fn);
  return () => { saveListeners.delete(fn); };
}

/** A save that has not come back after this long no longer blocks the next one. */
export const SAVE_ESCAPE_MS = 45_000;
let saveStartedAt = 0;
/**
 * Runs a save button's handler with the loader on from the first click, including any look-ups before the save itself.
 * A second click while one is running does nothing, so an entry cannot be sent twice.
 */
export async function runSave(handler: () => unknown): Promise<void> {
  if (saveStartedAt && Date.now() - saveStartedAt < SAVE_ESCAPE_MS) return;
  const startedAt = (saveStartedAt = Date.now());
  changePendingSaves(1);
  try {
    await handler();
  } finally {
    if (saveStartedAt === startedAt) saveStartedAt = 0;
    changePendingSaves(-1);
  }
}

export async function request<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (!isSaveRequest(path, options.method)) return send<T>(path, options);
  changePendingSaves(1);
  try {
    return await send<T>(path, options);
  } finally {
    changePendingSaves(-1);
  }
}

async function send<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const tenantId = getTenantId();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(tenantId ? { 'x-tenant-id': tenantId } : {}),
    ...(options.headers as Record<string, string>),
  };

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers, credentials: 'include' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// ── Generic paginated list ────────────────────────────────────────────────────
export async function listRecords<T>(
  resource: string,
  params: Record<string, string | number> = {}
) {
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)])
  ).toString();
  return request<{ data: T[]; pagination: any }>(`/api/${resource}${qs ? `?${qs}` : ''}`);
}

// ── Generic single-record fetch ───────────────────────────────────────────────
export async function getRecord<T>(resource: string, id: string) {
  return request<T>(`/api/${resource}/${id}`);
}

// ── Generic create ────────────────────────────────────────────────────────────
export async function createRecord<T>(resource: string, body: Partial<T>) {
  return request<T>(`/api/${resource}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// ── Generic update ────────────────────────────────────────────────────────────
export async function updateRecord<T>(resource: string, id: string, body: Partial<T>) {
  return request<{ success: boolean }>(`/api/${resource}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

// ── Generic delete ────────────────────────────────────────────────────────────
export async function deleteRecord(resource: string, id: string) {
  return request<{ success: boolean }>(`/api/${resource}/${id}`, {
    method: 'DELETE',
  });
}

// ── Universal Database Query API (Direct MariaDB Prisma Proxy) ───────────────
// Many components ask for the same table at the same time (e.g. vouchers, customers). Identical
// reads that are already in flight share one request, and at most a few run at once so the server
// is not flooded (queued requests were taking 15-36 s). Any write drops the shared reads.
const inFlightReads = new Map<string, Promise<any>>();
const MAX_PARALLEL_READS = 6;
let activeReads = 0;
const readWaiters: Array<() => void> = [];
async function withReadSlot<R>(fn: () => Promise<R>): Promise<R> {
  if (activeReads >= MAX_PARALLEL_READS) await new Promise<void>((resolve) => readWaiters.push(resolve));
  activeReads++;
  try {
    return await fn();
  } finally {
    activeReads--;
    readWaiters.shift()?.();
  }
}
function copyResult<R>(res: R): R {
  const r: any = res;
  return r && Array.isArray(r.data) ? ({ ...r, data: r.data.slice() } as R) : res;
}
async function writeCall<R>(fn: () => Promise<R>): Promise<R> {
  inFlightReads.clear();
  try {
    return await fn();
  } finally {
    inFlightReads.clear();
  }
}

export const dbApi = {
  query: <T = any>(table: string, options: any) => {
    const body = JSON.stringify(options);
    const key = `${getTenantId()}|${table}|${body}`;
    let p = inFlightReads.get(key);
    if (!p) {
      p = withReadSlot(() =>
        request<{ data: T; error: string | null; count?: number }>(`/api/db/${table}/query`, {
          method: 'POST',
          body,
        }),
      ).finally(() => {
        if (inFlightReads.get(key) === p) inFlightReads.delete(key);
      });
      inFlightReads.set(key, p);
    }
    return p.then((res) => copyResult(res)) as Promise<{ data: T; error: string | null; count?: number }>;
  },
  rpc: <T = any>(fn: string, params: any) =>
    writeCall(() => request<{ data: T; error: string | null }>(`/api/db/rpc/${fn}`, {
      method: 'POST',
      body: JSON.stringify(params ?? {}),
    })),
  upsert: <T = any>(table: string, data: any, onConflict?: string) =>
    writeCall(() => request<{ data: T; error: string | null }>(`/api/db/${table}/upsert`, {
      method: 'POST',
      body: JSON.stringify({ data, onConflict }),
    })),
  insert: <T = any>(table: string, data: any) =>
    writeCall(() => request<{ data: T; error: string | null }>(`/api/db/${table}/insert`, {
      method: 'POST',
      body: JSON.stringify({ data }),
    })),
  update: <T = any>(table: string, where: any, data: any) =>
    writeCall(() => request<{ data: T; error: string | null }>(`/api/db/${table}/update`, {
      method: 'POST',
      body: JSON.stringify({ where, data }),
    })),
  delete: <T = any>(table: string, where: any) =>
    writeCall(() => request<{ data: T; error: string | null }>(`/api/db/${table}/delete`, {
      method: 'POST',
      body: JSON.stringify({ where }),
    })),
};

// ── Auth API ─────────────────────────────────────────────────────────────────
export const authApi = {
  login: async (email: string, password: string) => {
    const res = await request<{ user: any; profile: any }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res?.user?.tenant_id) setTenantId(res.user.tenant_id);
    setTenantOrg(res?.user?.tenant_org);
    return res;
  },
  getSession: async () => {
    const res = await request<{ user: any; profile: any }>('/api/auth/session').catch(() => ({ user: null, profile: null }));
    if (res?.user?.tenant_id) setTenantId(res.user.tenant_id);
    setTenantOrg(res?.user?.tenant_org);
    return res;
  },
  logout: async () => {
    try {
      await request('/api/auth/logout', { method: 'POST' }).catch(() => {});
    } finally {
      setTenantId('');
    }
  },
};

// ── Domain helpers ───────────────────────────────────────────────────────────

// Properties
export const propertiesApi = {
  list: (p?: any) => listRecords('properties', p),
  get: (id: string) => getRecord('properties', id),
  create: (data: any) => createRecord('properties', data),
  update: (id: string, data: any) => updateRecord('properties', id, data),
  remove: (id: string) => deleteRecord('properties', id),
};

// Units
export const unitsApi = {
  list: (p?: any) => listRecords('units', p),
  get: (id: string) => getRecord('units', id),
  create: (data: any) => createRecord('units', data),
  update: (id: string, data: any) => updateRecord('units', id, data),
  remove: (id: string) => deleteRecord('units', id),
};

// Leases
export const leasesApi = {
  list: (p?: any) => listRecords('leases', p),
  get: (id: string) => getRecord('leases', id),
  create: (data: any) => createRecord('leases', data),
  update: (id: string, data: any) => updateRecord('leases', id, data),
  remove: (id: string) => deleteRecord('leases', id),
};

// Customers / Tenants
export const customersApi = {
  list: (p?: any) => listRecords('customers', p),
  get: (id: string) => getRecord('customers', id),
  create: (data: any) => createRecord('customers', data),
  update: (id: string, data: any) => updateRecord('customers', id, data),
  remove: (id: string) => deleteRecord('customers', id),
};

// Reservations
export const reservationsApi = {
  list: (p?: any) => listRecords('reservations', p),
  get: (id: string) => getRecord('reservations', id),
  create: (data: any) => createRecord('reservations', data),
  update: (id: string, data: any) => updateRecord('reservations', id, data),
  remove: (id: string) => deleteRecord('reservations', id),
};

// Finance – PDCs
export const pdcApi = {
  list: (p?: any) => listRecords('finance/pdcs', p),
};

// Finance – Bank Accounts
export const bankAccountsApi = {
  list: () => request<{ data: any[] }>('/api/finance/bank-accounts'),
};

// Finance – Financial Years
export const financialYearsApi = {
  list: () => request<{ data: any[] }>('/api/finance/financial-years'),
};

// Finance – Deposits
export const depositsApi = {
  list: (p?: any) => listRecords('finance/deposits', p),
};

// Finance – Payment Allocations
export const paymentAllocationsApi = {
  list: (p?: any) => listRecords('finance/payment-allocations', p),
};

// Accounting – Events
export const accountingEventsApi = {
  list: (p?: any) => listRecords('accounting/events', p),
  get: (id: string) => getRecord('accounting/events', id),
};

// Accounting – Vouchers
export const vouchersApi = {
  list: (p?: any) => listRecords('accounting/vouchers', p),
};

// Accounting – Chart of Accounts
export const coaApi = {
  list: () => request<{ data: any[] }>('/api/accounting/coa'),
};

// Accounting – SQL Ageing Report (D8)
export const ageingApi = {
  get: (type: 'ar' | 'ap', asOf?: string) =>
    request<{ data: any[]; totals: any; type: string; asOf: string }>(
      `/api/accounting/ageing?type=${type}${asOf ? `&as_of=${encodeURIComponent(asOf)}` : ''}`,
    ),
};

// HRMS – Employees
export const employeesApi = {
  list: (p?: any) => listRecords('hrms/employees', p),
  get: (id: string) => getRecord('hrms/employees', id),
};

// HRMS – Departments / Designations
export const departmentsApi = {
  list: () => request<{ data: any[] }>('/api/hrms/departments'),
};
export const designationsApi = {
  list: () => request<{ data: any[] }>('/api/hrms/designations'),
};

// HRMS – Payroll Syncs
export const payrollSyncsApi = {
  list: (p?: any) => listRecords('hrms/payroll-syncs', p),
};

// Procurement
export const purchaseRequestsApi = {
  list: (p?: any) => listRecords('procurement/purchase-requests', p),
};
export const purchaseOrdersApi = {
  list: (p?: any) => listRecords('procurement/purchase-orders', p),
};
export const vendorsApi = {
  list: () => request<{ data: any[] }>('/api/procurement/vendors'),
};
export const rfxApi = {
  list: (p?: any) => listRecords('procurement/rfx', p),
};
export const goodsReceiptsApi = {
  list: (p?: any) => listRecords('procurement/goods-receipts', p),
};

// Masters
export const mastersApi = {
  amenities: () => request<{ data: any[] }>('/api/masters/amenities'),
  leaseStatuses: () => request<{ data: any[] }>('/api/masters/lease-statuses'),
  propertyTypes: () => request<{ data: any[] }>('/api/masters/property-types'),
  securityDepositTypes: () => request<{ data: any[] }>('/api/masters/security-deposit-types'),
  vatTreatments: () => request<{ data: any[] }>('/api/masters/vat-treatments'),
  workLocations: () => request<{ data: any[] }>('/api/masters/work-locations'),
};

// Auth / Profiles
export const profilesApi = {
  get: (userId: string) => getRecord('auth/profile', userId),
  update: (userId: string, data: any) => updateRecord('auth/profile', userId, data),
};
export const notificationsApi = {
  list: (userId?: string) =>
    request<{ data: any[] }>(`/api/auth/notifications${userId ? `?user_id=${userId}` : ''}`),
};
export const permissionsApi = {
  list: () => request<{ data: any[] }>('/api/auth/permissions'),
};

export default request;
