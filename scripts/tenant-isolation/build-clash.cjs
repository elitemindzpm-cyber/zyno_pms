// Resolves the tenant_id / customer_id clash. Run AFTER build.cjs. Reads the live schema (read-only), then
//   * appends the extra statements to migration.sql / rollback.sql
//   * patches prisma/schema.prisma for the affected models
// Rule: tenant_id = SaaS organisation everywhere. customer_id = the renter/customer on the record.
const fs = require('fs'); const path = require('path');
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const ORG = 'a0000000-0000-0000-0000-000000000001';

// tenant_id held the renter, and customer_id did not exist: rename it, then add the org tenant_id.
const RENTER_ONLY = ['fin_deposits', 'fin_pdc_register', 'maintenance_tickets', 'fin_legal_receivables', 'fin_payment_allocations'];
// customer_id already exists; tenant_id was written inconsistently: make it the org id.
const ORG_FIX = ['fin_accounting_events', 'fin_accounting_event_lines', 'payments', 'fin_voucher_lines', 'fin_transaction_receipts', 'journal_entries'];

(async () => {
  const p = new PrismaClient();
  const idx = await p.$queryRawUnsafe("select table_name t, index_name i, group_concat(column_name order by seq_in_index) c, non_unique u from information_schema.statistics where table_schema=database() group by table_name, index_name, non_unique");
  await p.$disconnect();
  const tidIdx = (t) => idx.filter((x) => x.t === t && x.c.split(',').includes('tenant_id') && x.i !== 'PRIMARY');

  const up = ['', '-- ===== tenant_id / customer_id clash fix =====', '-- tenant_id = organisation; customer_id = renter. These tables are empty on the live DB, so no data moves.'];
  const down = ['', '-- ===== undo clash fix (run BEFORE the statements above) =====', ''];
  const downFirst = [];

  for (const t of RENTER_ONLY) {
    const old = tidIdx(t);
    for (const x of old) up.push(`ALTER TABLE \`${t}\` DROP INDEX \`${x.i}\`;`);
    up.push(`ALTER TABLE \`${t}\` CHANGE COLUMN \`tenant_id\` \`customer_id\` VARCHAR(36) NULL, ADD INDEX \`idx_${t.slice(0, 48)}_cust\` (\`customer_id\`);`);
    up.push(`ALTER TABLE \`${t}\` ADD COLUMN \`tenant_id\` VARCHAR(36) NOT NULL DEFAULT '${ORG}', ADD INDEX \`idx_${t.slice(0, 48)}_tenant\` (\`tenant_id\`);`);
    downFirst.push(`ALTER TABLE \`${t}\` DROP INDEX \`idx_${t.slice(0, 48)}_tenant\`, DROP COLUMN \`tenant_id\`;`);
    downFirst.push(`ALTER TABLE \`${t}\` DROP INDEX \`idx_${t.slice(0, 48)}_cust\`, CHANGE COLUMN \`customer_id\` \`tenant_id\` VARCHAR(36) NULL;`);
    for (const x of old) downFirst.push(`ALTER TABLE \`${t}\` ADD INDEX \`${x.i}\` (${x.c.split(',').map((c) => '`' + (c === 'tenant_id' ? 'tenant_id' : c) + '`').join(',')});`);
  }
  for (const t of ORG_FIX) {
    const hasIdx = tidIdx(t).length > 0;
    up.push(`ALTER TABLE \`${t}\` MODIFY COLUMN \`tenant_id\` VARCHAR(36) NOT NULL DEFAULT '${ORG}'${hasIdx ? '' : `, ADD INDEX \`idx_${t.slice(0, 48)}_tenant\` (\`tenant_id\`)`};`);
    downFirst.push(`ALTER TABLE \`${t}\` ${hasIdx ? '' : `DROP INDEX \`idx_${t.slice(0, 48)}_tenant\`, `}MODIFY COLUMN \`tenant_id\` VARCHAR(36) NULL;`);
  }
  const dir = __dirname;
  fs.appendFileSync(path.join(dir, 'migration.sql'), up.join('\n') + '\n');
  fs.appendFileSync(path.join(dir, 'rollback.sql'), '\n-- NOTE: run the clash-fix undo block below FIRST, then the statements above it.\n' + down.concat(downFirst).join('\n') + '\n');

  // ── Prisma schema ──
  const file = path.join(dir, '..', '..', 'prisma', 'schema.prisma');
  let src = fs.readFileSync(file, 'utf8');
  const block = (t) => new RegExp(`(^model ${t} \\{\\r?\\n)([\\s\\S]*?)(^\\})`, 'm');
  for (const t of RENTER_ONLY) {
    src = src.replace(block(t), (_m, a, body, z) => {
      body = body.replace(/^ {2}tenant_id( +)String\??( +)@db\.VarChar\(36\)\r?\n/m, (l) => l.replace('tenant_id', 'customer_id').replace(/String\?/, 'String?'));
      body = body.replace(/@@index\(\[tenant_id\], map: "[^"]+"\)\r?\n/g, '');
      body += `  tenant_id String @default("${ORG}") @db.VarChar(36)\r\n  @@index([tenant_id], map: "idx_${t.slice(0, 48)}_tenant")\r\n  @@index([customer_id], map: "idx_${t.slice(0, 48)}_cust")\r\n`;
      return a + body + z;
    });
  }
  for (const t of ORG_FIX) {
    src = src.replace(block(t), (_m, a, body, z) => {
      body = body.replace(/^ {2}tenant_id +String\?? +@db\.VarChar\(36\)\r?\n/m, `  tenant_id String @default("${ORG}") @db.VarChar(36)\r\n`);
      if (!/@@index\(\[tenant_id\]/.test(body)) body += `  @@index([tenant_id], map: "idx_${t.slice(0, 48)}_tenant")\r\n`;
      return a + body + z;
    });
  }
  fs.writeFileSync(file, src);

  // ── scoped-model list: add these tables ──
  const f2 = path.join(dir, '..', '..', 'server', 'lib', 'tenant-scoped-models.ts');
  let s2 = fs.readFileSync(f2, 'utf8');
  const add = [...RENTER_ONLY, ...ORG_FIX];
  s2 = s2.replace(/new Set<string>\((\[[^\]]*\])\);\n\/\/ Not filtered/, (_m, arr) => {
    const set = Array.from(new Set([...JSON.parse(arr), ...add]));
    return `new Set<string>(${JSON.stringify(set)});\n// Not filtered`;
  });
  fs.writeFileSync(f2, s2);
  console.log('Clash fix generated. RENTER_ONLY:', RENTER_ONLY.length, 'ORG_FIX:', ORG_FIX.length);
})();
