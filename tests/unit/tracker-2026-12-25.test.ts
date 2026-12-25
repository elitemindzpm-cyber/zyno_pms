import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBalanceSheet, describeAccounts } from '../../server/lib/financial-statements';
import { DEFAULT_STORE, receiptRemarks, storeList, storeNumber } from '../../server/lib/procurement-qty';
import { parseReceiptRemarks } from '../../src/lib/procurement/receipt-remarks';
import { parseVehicle, vehicleCategory } from '../../src/lib/finance/vehicle-expenses';

const coa = [
  ['11000', 'PPE Land Cost', 'Fixed Assets'], ['11000001', 'Land', 'Fixed Assets'],
  ['12000', 'Bank', 'Current Assets'], ['12000001', 'CBQ', 'Current Assets'], ['12000002', 'Dukhan', 'Current Assets'],
  ['12412', 'Staff Current Account', 'Current Assets'], ['12412001', 'Staff Advance', 'Current Assets'],
  ['12413', 'Tenant Receivables', 'Current Assets'], ['12413001', 'Tenant Receivables', 'Current Assets'],
  ['12800', 'Inventory', 'Current Assets'], ['12800001', 'Stock-Inventory', 'Current Assets'],
  ['21000', 'Sundry Creditors', 'Current Liabilities'], ['21000002', 'Supplier', 'Current Liabilities'],
  ['31000', 'Capital', 'Capital'], ['31000001', 'Owner', 'Capital'],
].map(([account_code, account_name, group_name]) => ({ account_code, account_name, group_name }));
const acc = (code: string, type: string, debit: number, credit: number) => ({ code, type, debit, credit });
const sheet = () => buildBalanceSheet(describeAccounts([
  acc('12800001', 'Assets', 2075, 0), acc('12000001', 'Assets', 1000, 0), acc('12000002', 'Assets', 0, 300), acc('11000001', 'Assets', 5000, 0),
  acc('12412001', 'Assets', 0, 400), acc('12413001', 'Assets', 0, 50), acc('21000002', 'Liabilities', 0, 325), acc('31000001', 'Capital', 0, 6000),
  acc('41100001', 'Revenue', 0, 1500), acc('51101001', 'Expenses', 500, 0),
], coa), 1000);

test('balance sheet follows the chart of accounts and balances', () => {
  const s = sheet();
  assert.deepEqual(s.assets.map((g) => g.name), ['Fixed Assets', 'Current Assets']);
  assert.deepEqual(s.assets[1].heads.map((h) => h.code), ['12000', '12800']);
  assert.equal(s.totalAssets, 8075);
  assert.equal(s.totalLiabilitiesAndEquity, 8075);
  assert.equal(s.isBalanced, true);
});

test('stock is under Inventory, not Bank', () => {
  const heads = sheet().assets[1].heads;
  assert.deepEqual(heads.find((h) => h.name === 'Inventory')?.ledgers, [{ code: '12800001', name: 'Stock-Inventory', amount: 2075 }]);
  assert.equal(heads.find((h) => h.name === 'Bank')?.total, 1000);
});

test('a staff advance in credit is not a tenant overpayment', () => {
  const heads = sheet().liabilities[0].heads;
  assert.deepEqual(heads.map((h) => [h.name, h.total]), [
    ['Sundry Creditors', 325], ['Bank Overdraft', 300], ['Staff Current Account (credit balance)', 400], ['Customer Advances (tenant overpayments)', 50],
  ]);
});

test('a ledger missing from the chart takes the heading of its GL head', () => {
  const [a] = describeAccounts([acc('12800999', 'Assets', 1, 0)], coa);
  assert.equal(a.group, 'Current Assets');
  assert.equal(a.headName, 'Inventory');
});

test('store numbers follow the list and do not change when a store is added', () => {
  const before = storeList('["Main Facility Stores","Pearl Store"]');
  assert.deepEqual(before, [DEFAULT_STORE, 'Pearl Store']);
  assert.equal(storeNumber(before, 'main facility stores'), '01');
  assert.equal(storeNumber(storeList('["Main Facility Stores","Pearl Store","Lusail Store"]'), 'Pearl Store'), '02');
  assert.equal(storeNumber(before, 'Unknown'), null);
  assert.deepEqual(storeList('not json'), [DEFAULT_STORE]);
});

test('delivery note and supplier invoice survive a round trip through the remarks', () => {
  assert.deepEqual(parseReceiptRemarks(receiptRemarks('DN-77', 'INV/5', 'Two boxes\nopened')), { deliveryNote: 'DN-77', supplierInvoice: 'INV/5', remarks: 'Two boxes\nopened' });
  assert.deepEqual(parseReceiptRemarks(receiptRemarks('', null, 'Inward for PO')), { deliveryNote: '', supplierInvoice: '', remarks: 'Inward for PO' });
  assert.equal(receiptRemarks('', '', ''), null);
  assert.equal(parseReceiptRemarks(null).remarks, '');
});

test('vehicles are read from their cost centers', () => {
  assert.deepEqual(parseVehicle({ id: 4, code: '632368', name: '632368 - Sentra (2016 Nissan)' }),
    { id: '4', vehicleNo: '632368', name: '632368 - Sentra (2016 Nissan)', vehicleName: 'Sentra', model: '2016', brandName: 'Nissan' });
  assert.equal(parseVehicle({ id: 9, code: '215517', name: '215517 - Lexus (Toyota)' }).model, '—');
});

test('an expense category comes from the description, then the ledger name', () => {
  assert.equal(vehicleCategory('Petrol for pickup', 'Vehicle Maintenance Cost'), 'Fuel & Running');
  assert.equal(vehicleCategory('Bill 1612', 'Vehicle Maintenance Cost'), 'Repair & Maintenance');
  assert.equal(vehicleCategory('Istimara renewal', 'Government Charges'), 'Insurance & Istimara');
  assert.equal(vehicleCategory('Parking', 'Other'), 'Other Vehicle Expense');
});
