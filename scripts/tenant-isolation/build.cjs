// Generates (does NOT execute) the tenant_id migration for every base table that lacks it, plus a rollback,
// and optionally patches prisma/schema.prisma to match.
//   node scripts/tenant-isolation/build.cjs            -> writes migration.sql / rollback.sql (read-only DB access)
//   node scripts/tenant-isolation/build.cjs --schema   -> also adds tenant_id to the matching Prisma models
const fs = require('fs');
const path = require('path');
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const DEFAULT_TENANT = 'a0000000-0000-0000-0000-000000000001'; // existing customer (Al Ameen); backfills current rows
// The tenant registry itself is not tenant-scoped.
const SKIP = new Set(['tenant_organisations']);

(async () => {
  const p = new PrismaClient();
  const tables = await p.$queryRawUnsafe(
    "select table_name n from information_schema.tables where table_schema=database() and table_type='BASE TABLE' order by 1");
  const have = new Set((await p.$queryRawUnsafe(
    "select table_name n from information_schema.columns where table_schema=database() and column_name='tenant_id'")).map((x) => x.n));
  await p.$disconnect();

  const todo = tables.map((t) => t.n).filter((n) => !have.has(n) && !SKIP.has(n));
  const up = ['-- tenant_id migration (generated). BACK UP pms_db BEFORE RUNNING.',
    `-- Existing rows are backfilled to the current customer ${DEFAULT_TENANT} via the column default.`,
    `-- Tables: ${todo.length}`, ''];
  const down = ['-- Rollback for migration.sql', ''];
  for (const t of todo) {
    up.push(`ALTER TABLE \`${t}\` ADD COLUMN \`tenant_id\` VARCHAR(36) NOT NULL DEFAULT '${DEFAULT_TENANT}', ADD INDEX \`idx_${t.slice(0, 50)}_tenant\` (\`tenant_id\`);`);
    down.push(`ALTER TABLE \`${t}\` DROP INDEX \`idx_${t.slice(0, 50)}_tenant\`, DROP COLUMN \`tenant_id\`;`);
  }
  const dir = __dirname;
  fs.writeFileSync(path.join(dir, 'migration.sql'), up.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'rollback.sql'), down.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify(todo, null, 1));
  console.log(`Wrote migration.sql / rollback.sql for ${todo.length} tables (already had tenant_id: ${have.size}).`);

  if (process.argv.includes('--schema')) {
    const file = path.join(__dirname, '..', '..', 'prisma', 'schema.prisma');
    let src = fs.readFileSync(file, 'utf8');
    let patched = 0;
    for (const t of todo) {
      const re = new RegExp(`(^model ${t} \\{\\r?\\n)([\\s\\S]*?)(^\\})`, 'm');
      const m = src.match(re);
      if (!m || /\btenant_id\b/.test(m[2])) continue;
      const add = `  tenant_id String @default("${DEFAULT_TENANT}") @db.VarChar(36)\r\n  @@index([tenant_id], map: "idx_${t.slice(0, 50)}_tenant")\r\n`;
      src = src.replace(re, `$1$2${add}$3`);
      patched++;
    }
    fs.writeFileSync(file, src);
    console.log(`Patched ${patched} Prisma models.`);
  }
})();
