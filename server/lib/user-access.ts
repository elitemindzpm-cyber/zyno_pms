// server/lib/user-access.ts
// User-based access. An administrator can limit one user to chosen menu items; a user without such a
// record keeps everything their role allows. It only ever narrows the role, never widens it.
//
// The browser hides and blocks the individual pages. Many pages share tables, so the server works per area:
// a restricted user cannot change data that belongs only to areas they have no page in, and cannot read data
// none of their pages needs (read-access.ts).
import { Request, Response, NextFunction } from 'express';
import prisma from './prisma';
import { mayReadRoute } from './read-access';

export type Area =
  | 'portfolio' | 'leasing' | 'finance' | 'assets' | 'procurement' | 'vendors'
  | 'maintenance' | 'hrms' | 'ess' | 'config';

const SEGMENT_AREA: Record<string, Area> = {
  properties: 'portfolio', units: 'portfolio', leases: 'leasing', leasing: 'leasing', finance: 'finance',
  assets: 'assets', procurement: 'procurement', vendors: 'vendors', maintenance: 'maintenance', approvals: 'maintenance',
  hrms: 'hrms', ess: 'ess', masters: 'config', branding: 'config', imports: 'config', notifications: 'config',
  'audit-logs': 'config', permissions: 'config', users: 'config',
};
const CONSOLE_AREA: Record<string, Area> = {
  leasing: 'leasing', finance: 'finance', cashier: 'finance', maintenance: 'maintenance',
};

/** The area of a menu key such as "/admin/finance?tab=bank". Dashboards belong to no area. */
export function areaOfKey(key: string): Area | null {
  const [console_, segment] = key.split('?')[0].split('/').filter(Boolean);
  return SEGMENT_AREA[segment ?? ''] ?? CONSOLE_AREA[console_ ?? ''] ?? null;
}

export function areasOf(keys: string[]): Set<Area> {
  const out = new Set<Area>();
  for (const k of keys) {
    const a = areaOfKey(k);
    if (a) out.add(a);
  }
  return out;
}

// Which areas may change which data. Several areas post to the ledger, so the ledger lists all of them.
const LEDGER: Area[] = ['finance', 'leasing', 'procurement', 'vendors', 'maintenance', 'assets', 'hrms'];
const PURCHASING: Area[] = ['procurement', 'vendors', 'maintenance', 'finance'];
const PEOPLE: Area[] = ['hrms', 'ess', 'config'];
const LEASES: Area[] = ['leasing', 'portfolio', 'finance', 'config'];
const PROPERTY: Area[] = ['portfolio', 'leasing', 'config'];
const ASSETS: Area[] = ['assets', 'procurement', 'maintenance', 'hrms', 'leasing', 'finance'];
const ANY_WORK: Area[] = ['portfolio', 'leasing', 'finance', 'assets', 'procurement', 'vendors', 'maintenance', 'hrms', 'config'];

const TABLE_AREAS: [RegExp, Area[]][] = [
  [/^(users|profiles)$/, ['config']],
  [/^(fin_|erp_|coa_)/, LEDGER],
  [/^(proc_|procurement_)/, PURCHASING],
  [/^(hrms_|employees$|departments$|designations$)/, PEOPLE],
  [/^(assets|asset_|fixed_assets)/, ASSETS],
  [/^(maintenance_|material_usage|inventory_parts)/, ['maintenance', 'procurement', 'assets', 'leasing', 'ess']],
  [/^(leases|customers|reservations|lease_|key_handovers|rent_schedules)/, LEASES],
  [/^(properties|units|property_|unit_)/, PROPERTY],
];
const ROUTE_AREAS: [RegExp, Area[]][] = [
  [/^\/api\/(finance|accounting)(\/|$)/, LEDGER],
  [/^\/api\/procurement(\/|$)/, PURCHASING],
  // Storekeepers release the materials requested on work orders.
  [/^\/api\/maintenance(\/|$)/, ['maintenance', 'procurement', 'assets', 'leasing', 'ess']],
  [/^\/api\/hrms(\/|$)/, PEOPLE],
  [/^\/api\/assets(\/|$)/, ASSETS],
  [/^\/api\/(leases|customers|reservations)(\/|$)/, LEASES],
  [/^\/api\/(properties|units)(\/|$)/, PROPERTY],
  [/^\/api\/masters(\/|$)/, ['config', 'hrms']],
];
// Shared by every signed-in user, or carrying their own checks. /api/kv holds screen state for all modules.
const EXEMPT = /^\/api\/(auth|access|workflows|kv|portal|payments|health|period-locks)(\/|$)/;

/** Areas that may make this request, or null when it needs no area (reads and shared endpoints). */
export function areasForRequest(method: string, rawPath: string): Area[] | null {
  // Routes match any letter case and percent-encoding, so compare the same way.
  let path = rawPath;
  try { path = decodeURIComponent(rawPath); } catch { /* malformed: compared as sent */ }
  path = path.toLowerCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || EXEMPT.test(path)) return null;
  const db = /^\/api\/db\/([^/]+)\/([^/]+)/.exec(path);
  if (db) {
    const [, table, op] = db;
    if (op === 'query') return null;
    if (table === 'rpc') return op === 'proc_next_document_number' ? ANY_WORK : LEDGER;
    if (/^(system_notifications|security_audit_logs)$/i.test(table)) return null;
    // Old names the generic endpoint still accepts.
    const alias: Record<string, string> = {
      pdcs: 'fin_', gl_accounts: 'fin_', vouchers: 'fin_', accounting_events: 'fin_', deposits: 'fin_',
      bank_accounts: 'fin_', vendors: 'fin_',
    };
    const name = alias[table.toLowerCase()] ?? table.toLowerCase();
    return TABLE_AREAS.find(([re]) => re.test(name))?.[1] ?? ANY_WORK;
  }
  return ROUTE_AREAS.find(([re]) => re.test(path))?.[1] ?? ANY_WORK;
}

/** Keys saved for a user, or null when the user is not restricted. */
export function parseKeys(raw: string | null | undefined): string[] | null {
  if (raw === null || raw === undefined) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];   // an unreadable record must not grant access
  }
}

/** True when the tables of the migration have not been created yet, so nobody can be restricted. */
export const isMissingTable = (e: any) => e?.code === 'P2021';

const CACHE_MS = 15_000;
const cache = new Map<string, { at: number; keys: string[] | null }>();
export const forgetUserAccess = (userId: string) => { cache.delete(userId); };

export async function allowedKeysFor(userId: string, role: string | undefined): Promise<string[] | null> {
  if (role === 'SUPER_ADMIN' || role === 'TENANT') return null;
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.keys;
  let keys: string[] | null = null;
  try {
    const row = await prisma.user_access_rights.findFirst({ where: { user_id: userId }, select: { allowed_keys: true } });
    keys = parseKeys(row?.allowed_keys);
  } catch (e) {
    if (!isMissingTable(e)) throw e;
  }
  cache.set(userId, { at: Date.now(), keys });
  return keys;
}

/** Mount after requireSession and tenantContext. */
export async function userAccessPolicy(req: Request, res: Response, next: NextFunction) {
  const claims = (req as any).user;
  if (!claims?.sub) return next();
  const needed = areasForRequest(req.method, req.path);
  try {
    const keys = await allowedKeysFor(claims.sub, claims.role);
    if (!keys) return next();
    const mine = areasOf(keys);
    (req as any).userAreas = mine;   // /api/db applies it per table (see read-access.ts)
    if (needed ? needed.some((a) => mine.has(a)) : mayReadRoute(mine, req.path)) return next();
    return res.status(403).json({ data: null, error: 'Your user access does not include this module. Ask your administrator.' });
  } catch (e: any) {
    console.error('[user-access]', e?.message);
    return res.status(503).json({ data: null, error: 'Your access rights could not be checked. Please try again.' });
  }
}
