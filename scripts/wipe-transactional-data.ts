/**
 * Clears all operational data and keeps only the setup the business asked to keep.
 *
 * KEEPS   Properties, Customers, Banks, Chart of Accounts, users / roles / organisations, master (mst_*) lists and
 *         settings, and Employees / HR (hrms_*).
 * DELETES units, leases, PDCs, deposits, vouchers and ledger lines, invoices, reservations, maintenance,
 *         procurement, assets, vendors, payroll postings and everything else operational. It also removes the
 *         per-unit sub-ledger accounts from the Chart of Accounts (the ones created for each unit), but never the
 *         base accounts such as Cash In Hand, Petty Cash, Tenant Rent Receivable or Deposits.
 *
 * Safe by default: with no flags it only PRINTS what it would do (a dry run). To really delete:
 *     npx tsx scripts/wipe-transactional-data.ts --execute --confirm=WIPE-LIVE-DATA
 * All deletes run in ONE transaction, so a failure leaves the data untouched. There is NO backup and NO undo.
 */
import { Prisma } from '@prisma/client';
import prisma from '../server/lib/prisma';

const KEEP_EXACT = new Set<string>([
  // Properties
  'properties', 'property_amenities', 'property_images', 'property_coa_mapping', 'amenities',
  // Customers
  'customers', 'fin_customers',
  // Banks
  'fin_banks', 'fin_bank_accounts',
  // Chart of accounts and its posting setup
  'fin_coa_accounts', 'fin_account_mappings', 'fin_transaction_account_rules', 'fin_cost_centers',
  'fin_financial_years', 'fin_posting_periods', 'fin_tax_configs', 'fin_regions', 'fin_budget_heads',
  // Users, roles, organisation, platform setup
  'users', 'profiles', 'role_permissions', 'tenant_organisations', 'platform_subscription_plans',
  'tenant_subscription_invoices', 'modules', 'system_configurations', 'security_audit_logs',
  'app_sequences', 'app_kv_store', 'pms_app_state',
  // Settings-like tables
  'pricing_rules', 'proc_trade_categories', 'proc_document_sequences',
  'procurement_policy_rules', 'procurement_policy_versions', 'procurement_approval_delegations',
  // Employees / HR (non-hrms_ names)
  'employees', 'departments', 'designations',
]);
const KEEP_PATTERNS = [/^coa_/, /^erp_chart_of_accounts/, /^mst_/, /^hrms_/];

// Base accounts that must never be removed even if they are reachable from a unit mapping.
const PROTECTED_COA = ['12100001', '12100002', '12413001', '21400001', '21500001'];
const UNIT_GL = ['12100', '12413', '21400', '21500'];

const keep = (t: string) => KEEP_EXACT.has(t) || KEEP_PATTERNS.some((r) => r.test(t));

async function main() {
  const execute = process.argv.includes('--execute');
  const confirmed = process.argv.includes('--confirm=WIPE-LIVE-DATA');

  const dbRows = await prisma.$queryRawUnsafe<{ db: string; host: string }[]>('SELECT DATABASE() AS db, @@hostname AS host');
  const tables = (await prisma.$queryRawUnsafe<{ t: string }[]>(
    "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'",
  )).map((r) => String(r.t));

  console.log(`Database: ${dbRows[0]?.db}  (server ${dbRows[0]?.host})`);
  console.log(`Mode: ${execute && confirmed ? 'EXECUTE (deletes data)' : 'DRY RUN (nothing is deleted)'}\n`);

  // Only tables Prisma knows as models are ever deleted. Anything else in the database is left alone and listed.
  const models = new Set(Prisma.dmmf.datamodel.models.map((m) => m.dbName || m.name));
  const modelTables = new Set(tables.filter((t) => models.has(t)));

  const toDelete = tables.filter((t) => modelTables.has(t) && !keep(t)).sort();
  const kept = tables.filter((t) => keep(t)).sort();
  const unclassified = tables.filter((t) => !modelTables.has(t) && !keep(t)).sort();

  const count = async (t: string) => Number((await prisma.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) AS c FROM \`${t}\``))[0]?.c ?? 0);

  console.log('WILL DELETE ALL ROWS FROM:');
  let totalRows = 0;
  for (const t of toDelete) {
    const c = await count(t);
    totalRows += c;
    if (c > 0) console.log(`  ${t.padEnd(44)} ${c}`);
  }
  console.log(`  (${toDelete.length} tables, ${totalRows} rows in total; empty tables not listed)\n`);

  // Per-unit sub-ledger accounts in the chart of accounts: the ones the unit mapping points to.
  const hasUnitSl = tables.includes('fin_unit_sl_accounts');
  const orphanCoa = hasUnitSl
    ? await prisma.$queryRawUnsafe<{ id: string; account_code: string; account_name: string }[]>(
        `SELECT a.id, a.account_code, a.account_name FROM fin_coa_accounts a
         WHERE a.account_level = 'SL'
           AND a.id IN (SELECT coa_account_id FROM fin_unit_sl_accounts WHERE coa_account_id IS NOT NULL)
           AND a.account_code NOT IN (${PROTECTED_COA.map((c) => `'${c}'`).join(',')})`,
      )
    : [];
  console.log(`CHART OF ACCOUNTS: ${orphanCoa.length} per-unit sub-ledger accounts will be removed`);
  for (const a of orphanCoa.slice(0, 15)) console.log(`  ${a.account_code}  ${a.account_name}`);
  if (orphanCoa.length > 15) console.log(`  ... and ${orphanCoa.length - 15} more`);
  // Unit-style accounts that no mapping points to: shown for review only, never deleted here.
  const unmapped = await prisma.$queryRawUnsafe<{ account_code: string; account_name: string }[]>(
    `SELECT account_code, account_name FROM fin_coa_accounts
     WHERE account_level = 'SL' AND (${UNIT_GL.map((g) => `account_code LIKE '${g}___'`).join(' OR ')})
       AND account_code NOT IN (${PROTECTED_COA.map((c) => `'${c}'`).join(',')})
       ${hasUnitSl ? 'AND id NOT IN (SELECT coa_account_id FROM fin_unit_sl_accounts WHERE coa_account_id IS NOT NULL)' : ''}`,
  );
  if (unmapped.length) {
    console.log(`  FOR REVIEW (not deleted): ${unmapped.length} similar accounts with no unit mapping: ${unmapped.slice(0, 10).map((a) => a.account_code).join(', ')}${unmapped.length > 10 ? ', ...' : ''}`);
  }
  console.log('');

  console.log(`KEPT UNTOUCHED (${kept.length} tables):`);
  for (const t of kept) console.log(`  ${t.padEnd(44)} ${await count(t)}`);
  if (unclassified.length) {
    console.log(`\nNOT CLASSIFIED, LEFT UNTOUCHED (${unclassified.length}): ${unclassified.join(', ')}`);
  }

  if (!execute || !confirmed) {
    console.log('\nDry run only. To delete: --execute --confirm=WIPE-LIVE-DATA');
    return;
  }

  console.log('\nDeleting inside one transaction...');
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
      // The unit sub-ledger accounts first: the mapping that identifies them is deleted with the other unit tables.
      if (orphanCoa.length) {
        for (let i = 0; i < orphanCoa.length; i += 200) {
          const ids = orphanCoa.slice(i, i + 200).map((a) => `'${String(a.id).replace(/'/g, '')}'`).join(',');
          await tx.$executeRawUnsafe(`DELETE FROM fin_coa_accounts WHERE id IN (${ids})`);
        }
      }
      for (const t of toDelete) await tx.$executeRawUnsafe(`DELETE FROM \`${t}\``);
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
    },
    { timeout: 10 * 60 * 1000, maxWait: 60 * 1000 },
  );
  console.log('Done. Verifying...');
  for (const t of toDelete) {
    const c = await count(t);
    if (c > 0) console.log(`  WARNING: ${t} still has ${c} rows`);
  }
  console.log('Finished.');
}

main()
  .catch((e) => { console.error('FAILED (nothing was changed):', e?.message || e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
