// Creates 11200 Accumulated Depreciation with one account per depreciation expense account (51106001-011),
// moves the depreciation that was credited to 11000 PPE Land Cost, and creates fin_tb_notes. Safe to run again.
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import prisma from '../../../server/lib/prisma';
import { postGlEvent } from '../../../server/services/posting';

const GL = '11200';
const ACCOUNTS = [
  'Machinery (Light)', 'Furniture & Fixtures', 'Office Equipment', 'Commercial Kitchen Equipment', 'Appliances',
  'IT Software', 'Sports And Gym Equipment', 'Tools And Equipment', 'CCTV Systems', 'Access Control', 'Vehicles',
].map((n, i) => ({ code: `${GL}${String(i + 1).padStart(3, '0')}`, name: `Accumulated Depreciation - ${n}` }));

async function main() {
  await prisma.$transaction(async (tx: any) => {
    const land = await tx.coa_gl.findUnique({ where: { code: '11000' } });
    if (!land) throw new Error('GL 11000 not found in coa_gl');
    const same = { class_id: land.class_id, group_id: land.group_id, type_id: land.type_id, class_code: land.class_code, group_code: land.group_code, type_code: land.type_code };
    const gl = (await tx.coa_gl.findUnique({ where: { code: GL } }))
      ?? (await tx.coa_gl.create({ data: { code: GL, name: 'Accumulated Depreciation', normal_balance: 'Credit', ...same } }));
    const base = { account_type: 'Assets', group_name: 'Fixed Assets', class_name: 'Fixed Assets' };
    const parent = (await tx.fin_coa_accounts.findFirst({ where: { account_code: GL } }))
      ?? (await tx.fin_coa_accounts.create({ data: { account_code: GL, account_name: 'Accumulated Depreciation', account_level: 'GL', ...base } }));
    for (const a of ACCOUNTS) {
      if (!(await tx.coa_sl.findUnique({ where: { code: a.code } }))) {
        await tx.coa_sl.create({ data: { code: a.code, name: a.name, normal_balance: 'Credit', gl_id: gl.id, gl_code: gl.code, ...same } });
      }
      if (!(await tx.fin_coa_accounts.findFirst({ where: { account_code: a.code } }))) {
        await tx.fin_coa_accounts.create({ data: { account_code: a.code, account_name: a.name, account_level: 'SL', parent_id: parent.id, parent_account_id: parent.id, ...base } });
      }
    }
  }, { timeout: 120000, maxWait: 30000 });
  const made = await prisma.fin_coa_accounts.findMany({ where: { account_code: { startsWith: GL } }, orderBy: { account_code: 'asc' } });
  console.log('accounts:', made.map((a) => `${a.account_code} ${a.account_name}`).join('; '));

  // The laptop's depreciation (EVT-85E1525C) was credited to Land Cost.
  const wrong = await prisma.$queryRaw<any[]>`SELECT COALESCE(SUM(l.credit_amount - l.debit_amount), 0) AS n FROM fin_voucher_lines l WHERE l.account_code = '11000'`;
  const amount = Number(wrong[0].n);
  if (Math.abs(amount - 84.97) < 0.005) {
    const posted = await postGlEvent({
      eventType: 'MANUAL_JOURNAL', sourceType: 'DEPRECIATION_CORRECTION', sourceId: 'EVT-85E1525C',
      idempotencyKey: 'fix:accumulated-depreciation:EVT-85E1525C',
      description: 'Correction: laptop depreciation (EVT-85E1525C) moved from 11000 PPE Land Cost to Accumulated Depreciation',
      postingDate: new Date('2026-12-30T12:00:00Z'),
      lines: [{ code: '11000', debit: amount, credit: 0 }, { code: '11200003', debit: 0, credit: amount }],
    });
    console.log('journal:', posted.voucherNumber, amount, posted.duplicate ? '(already posted)' : '');
  } else console.log('no correction posted; 11000 net credit is', amount);
  const net = await prisma.$queryRaw<any[]>`SELECT account_code, SUM(debit_amount) dr, SUM(credit_amount) cr FROM fin_voucher_lines WHERE account_code IN ('11000','11200003') GROUP BY account_code`;
  console.log('after:', net.map((r) => `${r.account_code} dr ${Number(r.dr)} cr ${Number(r.cr)}`).join('; '));

  const sql = readFileSync('prisma/manual-migrations/2026-12-30-tb-notes.sql', 'utf8').split('\n').filter((l) => !l.startsWith('--')).join('\n').trim().replace(/;$/, '');
  await prisma.$executeRawUnsafe(sql);
  const n = await prisma.$queryRawUnsafe<any[]>('SELECT COUNT(*) c FROM fin_tb_notes');
  console.log('fin_tb_notes rows:', Number(n[0].c));
}
main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e.message); await prisma.$disconnect(); process.exit(1); });
