import test from 'node:test';
import assert from 'node:assert/strict';
import { assetRows, assetTerms, costByCategory, isAssetLine } from '../../server/lib/grn-assets';

const receipt = { grnNumber: 'GRN-2026/01/00002', poNumber: 'PO-2026-000020', supplier: 'Supplier A', date: new Date('2026-12-26T00:00:00Z') };

test('capital items and asset codes are assets; stock and services are not', () => {
  assert.equal(isAssetLine({ item_type: 'CAPEX', item_code: 'ITEM-0005' }), true);
  assert.equal(isAssetLine({ item_type: 'INVENTORY', item_code: 'FUR-001' }), true);
  assert.equal(isAssetLine({ item_type: 'INVENTORY', item_code: 'MNT-1' }), false);
  assert.equal(isAssetLine({ item_type: 'CAPEX', item_code: 'SRV-1' }, false), false);
});

test('each unit becomes its own register row and the costs add up to the posted amount', () => {
  const rows = assetRows({ line_no: 1, item_name: 'Chair' }, 3, 1000, assetTerms('Chair', { method: 'SLM', life_years: '5' }, 'Furniture', 333.33), receipt);
  assert.deepEqual(rows.map((r) => r.purchase_cost), [333.33, 333.33, 333.34]);
  assert.deepEqual(rows.map((r) => r.asset_code), ['AST-2026-01-00002-1-1', 'AST-2026-01-00002-1-2', 'AST-2026-01-00002-1-3']);
  assert.equal(rows[0].life_of_asset, 60);
  assert.equal(rows[0].depreciation_rate, 20);
  assert.equal(rows[0].asset_status, 'Available');
  assert.throws(() => assetRows({ line_no: 1, item_name: 'Chair' }, 1.5, 10, assetTerms('Chair', {}, 'Furniture', 10), receipt), /whole units/);
});

test('depreciation entered on the receipt is checked', () => {
  assert.throws(() => assetTerms('Van', { life_years: '0' }, 'Vehicles', 100), /useful life/);
  assert.throws(() => assetTerms('Van', { salvage_value: '101' }, 'Vehicles', 100), /salvage/);
  assert.throws(() => assetTerms('Van', { method: 'WDV', rate: '' }, 'Vehicles', 100), /rate/);
  assert.throws(() => assetTerms('Van', { method: 'XYZ' }, 'Vehicles', 100), /method/);
  assert.equal(assetTerms('Land', { method: 'NONE' }, 'Land', 100).lifeMonths, null);
});

test('cost is grouped by category whatever its spelling', () => {
  assert.deepEqual(costByCategory([{ category: 'HVAC', amount: 10 }, { category: 'hvac', amount: 5 }, { category: 'Furniture', amount: 1 }]),
    [{ category: 'HVAC', amount: 15 }, { category: 'Furniture', amount: 1 }]);
});
