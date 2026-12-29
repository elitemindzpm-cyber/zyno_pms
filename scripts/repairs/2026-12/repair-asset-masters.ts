/**
 * The saved master lists were stored as JSON inside a JSON string, so the app could neither show them nor add
 * to them. This re-saves them encoded once, and adds the asset categories and subcategories already used on
 * assets to the Asset Category and Asset Subcategory masters. Nothing is removed.
 * Dry run by default (writes the backup only); APPLY=1 saves.
 */
import { existsSync, writeFileSync } from 'fs';
import prisma from '../../../server/lib/prisma';

const TENANT = 'a0000000-0000-0000-0000-000000000001';
const LISTS = 'zyno_custom_dynamic_masters_v1';
const FLAGS = 'zyno_master_mandatory_flags_v1';
const BACKUP = 'Documents/asset-masters-backup-2026-12-29.json';

type MasterEntry = { id: string; name: string; extra?: Record<string, unknown> };

/** Unwraps a value saved as JSON inside a JSON string. Throws rather than overwrite something unreadable. */
function parseStoredObject<T>(raw: string | null): T {
  let value: unknown = raw ? JSON.parse(raw) : {};
  while (typeof value === 'string') value = JSON.parse(value);
  if (!value || typeof value !== 'object') throw new Error('Saved value is not an object');
  return value as T;
}

(async () => {
  const apply = process.env.APPLY === '1';
  const rows = await prisma.$queryRaw<{ k: string; v: string }[]>`SELECT k, v FROM app_kv_store WHERE tenant_id = ${TENANT} AND k IN (${LISTS}, ${FLAGS})`;
  const raw = (key: string) => rows.find((r) => r.k === key)?.v ?? null;
  const lists = parseStoredObject<Record<string, MasterEntry[]>>(raw(LISTS));
  const flags = parseStoredObject<Record<string, boolean>>(raw(FLAGS));

  const used = await prisma.$queryRaw<{ category: string | null; subcategory: string | null }[]>`
    SELECT DISTINCT category, subcategory FROM assets WHERE tenant_id = ${TENANT} ORDER BY category, subcategory`;

  const add = (key: string, name: string | null, extra?: Record<string, string>) => {
    const text = name?.trim();
    const list = (lists[key] ??= []);
    if (!text || list.some((e) => e.name.toLowerCase() === text.toLowerCase())) return;
    list.push({ id: `${key}-${Date.now()}-${list.length + 1}`, name: text, ...(extra ? { extra } : {}) });
  };
  for (const row of used) {
    add('asset_category', row.category);
    if (row.category) add('asset_subcategory', row.subcategory, { category: row.category.trim() });
  }

  for (const [key, list] of Object.entries(lists)) console.log(key.padEnd(20), list.length, list.map((e) => e.name).join(', '));
  console.log('mandatory flags', flags);

  if (!apply) {
    if (!existsSync(BACKUP)) writeFileSync(BACKUP, JSON.stringify(rows, null, 2));
    console.log(`DRY RUN. Previous values are in ${BACKUP}`);
  } else {
    if (!existsSync(BACKUP)) throw new Error('Run the dry run first so the previous values are backed up');
    for (const [key, value] of [[LISTS, lists], [FLAGS, flags]] as const) {
      await prisma.$executeRaw`UPDATE app_kv_store SET v = ${JSON.stringify(value)} WHERE tenant_id = ${TENANT} AND k = ${key}`;
    }
    console.log('Saved.');
  }
  await prisma.$disconnect();
})();
