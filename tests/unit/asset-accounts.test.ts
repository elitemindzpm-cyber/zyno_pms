import test from 'node:test';
import assert from 'node:assert/strict';
import { depreciationAccountsFor } from '../../server/lib/asset-accounts';
import { lastCompletedMonth } from '../../server/services/depreciation-run';

test('each asset category has a matching expense and accumulated depreciation account', () => {
  assert.deepEqual(depreciationAccountsFor('Furniture & Fixtures'), { expense: '51106002', accumulated: '11200002' });
  assert.equal(depreciationAccountsFor('Office Equipment').accumulated, '11200003');
  assert.equal(depreciationAccountsFor('IT & Security').accumulated, '11200003');
  assert.equal(depreciationAccountsFor('HVAC').accumulated, '11200001');
  assert.equal(depreciationAccountsFor('Electrical').accumulated, '11200001');
  assert.equal(depreciationAccountsFor('Appliances').accumulated, '11200005');
  assert.equal(depreciationAccountsFor('Staff').accumulated, '11200008');
});

test('automatic depreciation runs for the month that has ended', () => {
  assert.deepEqual(lastCompletedMonth(new Date(2027, 0, 1)), { period: '2026-12', end: '2026-12-31' });
  assert.deepEqual(lastCompletedMonth(new Date(2026, 11, 30)), { period: '2026-11', end: '2026-11-30' });
});
