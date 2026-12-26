import test from 'node:test';
import assert from 'node:assert/strict';
import { receiveGoodsTx } from '../../server/services/procurement-flow';

const PO = '11111111-1111-4111-8111-111111111111';
const REQ = '22222222-2222-4222-8222-222222222222';

/** Just enough of the database for a receipt: tables are arrays, raw SQL answers only what the flow asks. */
function fakeDb(lines: any[]) {
  const t: Record<string, any[]> = {
    proc_purchase_orders: [{ id: PO, doc_number: 'PO-1', status: 'APPROVED', vendor_id: 7 }],
    proc_purchase_order_lines: lines.map((l, i) => ({ id: `l${i + 1}`, purchase_order_id: PO, line_no: i + 1, accepted_quantity: 0, uom: 'Nos', ...l })),
    procurement_items: [{ item_code: 'ITEM-0005', category: 'Furniture', is_stockable: true }, { item_code: 'SRV-1', category: 'Labour', is_stockable: false }],
    fin_vendors: [{ id: 7, name: 'Supplier A' }],
    fin_coa_accounts: [{ id: 'a', account_code: '12800001', account_name: 'Stock-Inventory', account_level: 'SL', is_active: true },
      { id: 'b', account_code: '21000101', account_name: 'Supplier A', account_level: 'SL', is_active: true }],
  };
  const table = (n: string) => (t[n] ??= []);
  const hit = (row: any, where: any = {}): boolean => Object.entries(where).every(([k, v]: any) =>
    v && typeof v === 'object' ? (v.in ? v.in.includes(row[k]) : v.startsWith ? String(row[k]).startsWith(v.startsWith) : true) : row[k] === v);
  let next = 0;
  const model = (n: string) => ({
    findUnique: async ({ where }: any) => table(n).find((r) => hit(r, where)) ?? null,
    findFirst: async ({ where }: any = {}) => table(n).find((r) => hit(r, where)) ?? null,
    findMany: async ({ where }: any = {}) => table(n).filter((r) => hit(r, where)).map((r) => ({ ...r })),
    create: async ({ data }: any) => { const r = { id: `new${++next}`, is_active: true, ...data }; table(n).push(r); return r; },
    createMany: async ({ data }: any) => { table(n).push(...data); },
    update: async ({ where, data }: any) => Object.assign(table(n).find((r) => hit(r, where)), data),
  });
  const tx: any = new Proxy({
    $queryRaw: async (q: any) => {
      const sql = String(q?.join?.(' ') ?? '');
      if (sql.includes('app_kv_store')) return [{ v: '["Main Facility Stores"]' }];
      if (sql.includes('proc_document_sequences')) return [{ current_number: table('proc_goods_receipts').length + 1 }];
      return [];
    },
    $executeRaw: async () => 1,
  } as any, { get: (o, k: string) => (k === 'then' || k === 'module_period_locks' ? undefined : o[k] ?? model(k)) });
  const vouchers: any[] = [];
  return { tx, table, vouchers, post: async (v: any) => { vouchers.push(v); return [{ voucher_number: v.reference_no }]; } };
}
const body = (lines: any[], extra: any = {}) => ({ request_id: REQ, purchase_order_id: PO, warehouse_name: 'Main Facility Stores', grn_date: '2026-12-26', lines, ...extra });

test('sending the same receipt twice saves and posts it once', async () => {
  const db = fakeDb([{ item_type: 'INVENTORY', item_code: 'MNT-1', item_name: 'Lamp', quantity: 10, unit_rate: 5 }]);
  const req = body([{ po_line_id: 'l1', accepted: 4 }]);
  const first = await receiveGoodsTx(db.tx, req, null, db.post);
  const again = await receiveGoodsTx(db.tx, req, null, db.post);
  assert.equal(again.grn_number, first.grn_number);
  assert.equal(again.already_saved, true);
  assert.equal(db.table('proc_goods_receipts').length, 1);
  assert.equal(db.vouchers.length, 1);
  assert.equal(db.table('proc_purchase_order_lines')[0].accepted_quantity, 4);
});

test('a fully received order cannot be received again', async () => {
  const db = fakeDb([{ item_type: 'INVENTORY', item_code: 'MNT-1', item_name: 'Lamp', quantity: 1, unit_rate: 5000 }]);
  await receiveGoodsTx(db.tx, body([{ po_line_id: 'l1', accepted: 1 }]), null, db.post);
  await assert.rejects(receiveGoodsTx(db.tx, body([{ po_line_id: 'l1', accepted: 1 }], { request_id: REQ.replace(/2/g, '3') }), null, db.post), /CLOSED/);
  assert.equal(db.vouchers.length, 1);
});

test('assets go to the register and their own account; stock and services keep theirs', async () => {
  const db = fakeDb([
    { item_type: 'CAPEX', item_code: 'ITEM-0005', item_name: 'Desk', quantity: 2, unit_rate: 5000 },
    { item_type: 'INVENTORY', item_code: 'MNT-1', item_name: 'Lamp', quantity: 10, unit_rate: 5 },
    { item_type: 'OPEX', item_code: 'SRV-1', item_name: 'Fitting', quantity: 1, unit_rate: 200 },
  ]);
  const res = await receiveGoodsTx(db.tx, body([
    { po_line_id: 'l1', accepted: 2, asset: { category: 'Furniture', method: 'SLM', life_years: '10', salvage_value: '500' } },
    { po_line_id: 'l2', accepted: 10 }, { po_line_id: 'l3', accepted: 1 },
  ]), null, db.post);

  assert.equal(res.assets_created, 2);
  const [asset] = db.table('assets');
  assert.deepEqual([asset.asset_name, asset.purchase_cost, asset.life_of_asset, asset.salvage_value, asset.asset_status, asset.supplier],
    ['Desk', 5000, 120, 500, 'Available', 'Supplier A']);
  assert.deepEqual(db.table('inventory_parts').map((p) => p.sku), ['MNT-1']);

  const furniture = db.table('fin_coa_accounts').find((a) => a.account_name === 'Furniture');
  const byAccount = Object.fromEntries(db.vouchers[0].lines.map((l: any) => [l.account_code, l.debit - l.credit]));
  assert.deepEqual(byAccount, { 12800001: 50, [furniture.account_code]: 10000, 51004006: 200, 21000101: -10250 });
});

test('a wrong depreciation entry saves nothing', async () => {
  const db = fakeDb([{ item_type: 'CAPEX', item_code: 'ITEM-0005', item_name: 'Desk', quantity: 1, unit_rate: 100 }]);
  await assert.rejects(receiveGoodsTx(db.tx, body([{ po_line_id: 'l1', accepted: 1, asset: { life_years: '0' } }]), null, db.post), /useful life/);
  assert.equal(db.table('proc_goods_receipts').length, 0);
});
