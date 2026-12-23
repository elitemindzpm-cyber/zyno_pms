import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPnlMatrix } from '../../src/lib/finance/pnl-matrix';
import { procLineType } from '../../src/lib/procurement/line-type';
import { ensureFixedAssetLedgerTx, nextChildLedgerCode } from '../../server/lib/vendor-ledger';

test('property P&L puts ledgers in rows and properties in columns', () => {
  const m = buildPnlMatrix([
    { ledgers: [{ code: '41', name: 'Rent', section: 'Revenue', amount: 100 }, { code: '52', name: 'Water', section: 'Expenses', amount: 30 }] },
    { ledgers: [{ code: '41', name: 'Rent', section: 'Revenue', amount: 50 }, { code: '51', name: 'Power', section: 'Expenses', amount: 70 }] },
  ]);
  assert.deepEqual(m.income, [{ code: '41', name: 'Rent', amounts: [100, 50], total: 150 }]);
  assert.deepEqual(m.expenses.map((r) => [r.code, r.amounts]), [['51', [0, 70]], ['52', [30, 0]]]);
  assert.deepEqual(m.net.amounts, [70, -20]);
  assert.equal(m.net.total, 50);
});

test('order lines are stored under the types the database accepts', () => {
  assert.equal(procLineType('maintenance_spare', 'OPEX'), 'INVENTORY');
  assert.equal(procLineType('maintenance_spare', 'CAPEX'), 'CAPEX');
  assert.equal(procLineType('asset', 'OPEX'), 'CAPEX');
  assert.equal(procLineType('service', 'OPEX'), 'OPEX');
  assert.equal(procLineType(undefined), 'OPEX');
});

test('an asset is booked to its own category account, never to vendor advances', async () => {
  const fin: any[] = []; const gls: any[] = [{ id: 'g0', code: '11000' }]; const sls: any[] = [];
  const table = (rows: any[], key: string) => ({
    findUnique: async ({ where }: any) => rows.find((r) => r[key] === where[key]) || null,
    findMany: async ({ where }: any) => rows.filter((r) => r[key].startsWith(where[key].startsWith)),
    create: async ({ data }: any) => { const row = { id: `id${rows.length}`, is_active: true, ...data }; rows.push(row); return row; },
  });
  const tx = { $queryRaw: async () => [], fin_coa_accounts: table(fin, 'account_code'), coa_gl: table(gls, 'code'), coa_sl: table(sls, 'code') };
  assert.deepEqual(await ensureFixedAssetLedgerTx(tx, 'Furniture'), { code: '11100001', name: 'Furniture' });
  assert.deepEqual(await ensureFixedAssetLedgerTx(tx, 'HVAC'), { code: '11100002', name: 'HVAC' });
  assert.deepEqual(await ensureFixedAssetLedgerTx(tx, 'furniture'), { code: '11100001', name: 'Furniture' });
  assert.equal(fin.length, 3);
  assert.equal(sls.length, 2);
  assert.equal(nextChildLedgerCode('11100', ['11100', '11100009']), '11100010');
});
