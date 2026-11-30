// Applies migration.sql to the DB in .env, verifying row counts before and after.
require('dotenv').config();
const fs = require('fs'); const path = require('path');
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
async function counts() {
  const ts = await p.$queryRawUnsafe("select table_name n from information_schema.tables where table_schema=database() and table_type='BASE TABLE'");
  const out = {};
  for (const { n } of ts) out[n] = Number((await p.$queryRawUnsafe(`select count(*) c from \`${n}\``))[0].c);
  return out;
}
(async () => {
  const stmts = fs.readFileSync(path.join(__dirname, 'migration.sql'), 'utf8').split('\n').filter((l) => l.startsWith('ALTER TABLE'));
  const before = await counts();
  let ok = 0, skipped = 0; const failed = [];
  for (const s of stmts) {
    try { await p.$executeRawUnsafe(s); ok++; }
    catch (e) { if (/Duplicate column|Duplicate key name|check that column\/key exists/i.test(e.message)) skipped++; else failed.push([s.slice(0, 80), e.message.slice(-160)]); }
  }
  const after = await counts();
  const diff = Object.keys(before).filter((k) => before[k] !== after[k]);
  const miss = await p.$queryRawUnsafe("select t.table_name n from information_schema.tables t where table_schema=database() and table_type='BASE TABLE' and t.table_name<>'tenant_organisations' and not exists (select 1 from information_schema.columns c where c.table_schema=t.table_schema and c.table_name=t.table_name and c.column_name='tenant_id')");
  console.log(JSON.stringify({ statements: stmts.length, applied: ok, alreadyDone: skipped, failed, rowCountChanges: diff, tablesStillWithoutTenantId: miss.map((x) => x.n) }, null, 1));
  await p.$disconnect();
})();
