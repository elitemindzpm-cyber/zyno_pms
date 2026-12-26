import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  depreciationAsOf, depreciationMethodOf, depreciationSchedule, depreciationTerms, monthsCharged, nextMonthCharge,
} from '../../src/lib/asset-depreciation';

const SLM = { purchase_cost: '1000', life_of_asset: 60, depreciation_method: 'Straight Line Method (SLM)', depreciation_rate: '20', purchase_date: '2025-07-23' };
const WDV = { ...SLM, depreciation_method: 'Written Down Value (WDV)' };

test('the web and API copies are identical', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r/g, '');
  assert.equal(read('../../src/lib/asset-depreciation.ts'), read('../../server/lib/asset-depreciation.ts'));
});

test('the saved method decides, in every spelling the forms and imports use', () => {
  assert.equal(depreciationMethodOf('Straight Line (SLM)'), 'SLM');
  assert.equal(depreciationMethodOf('Written Down Value (WDV)'), 'WDV');
  assert.equal(depreciationMethodOf('None'), 'NONE');
  assert.equal(depreciationMethodOf('Units of Production'), 'UOP');
  assert.equal(depreciationMethodOf(null), 'SLM');
});

test('SLM charges the same amount every year down to salvage', () => {
  assert.deepEqual(depreciationSchedule(SLM).map((y) => y.charge), [200, 200, 200, 200, 200]);
  const s = depreciationSchedule({ ...SLM, salvage_value: 100 });
  assert.deepEqual(s.map((y) => y.charge), [180, 180, 180, 180, 180]);
  assert.equal(s.at(-1)!.closing, 100);
});

test('WDV applies the saved rate to the reducing book value', () => {
  assert.deepEqual(depreciationSchedule(WDV).map((y) => y.charge), [200, 160, 128, 102.4, 81.92]);
  assert.equal(depreciationTerms({ ...WDV, depreciation_rate: 35 }).ratePct, 35);
  assert.equal(depreciationSchedule({ ...WDV, salvage_value: 700 }).at(-1)!.closing, 700);
});

test('position as of a date counts month-ends from the purchase month', () => {
  assert.equal(monthsCharged('2025-07-23', '2025-07-30'), 0);
  assert.equal(monthsCharged('2025-07-23', '2025-07-31'), 1);
  assert.equal(monthsCharged('2025-07-23T00:00:00.000Z', '2026-12-26'), 17);
  const slm = depreciationAsOf(SLM, '2026-12-26');
  assert.equal(slm.accumulated, 283.33);
  assert.equal(slm.bookValue, 716.67);
  assert.equal(depreciationAsOf(WDV, '2026-12-26').accumulated, 266.67);
});

test('due is what is not posted yet, and stops after the life ends', () => {
  assert.equal(depreciationAsOf({ ...SLM, closing_accumulated_depreciation: 200 }, '2026-12-26').due, 83.33);
  const end = depreciationAsOf(SLM, '2040-01-01');
  assert.deepEqual([end.accumulated, end.bookValue, end.annualCharge], [1000, 0, 0]);
});

test('None, Units of Production, zero cost and no purchase date charge nothing', () => {
  for (const a of [{ ...SLM, depreciation_method: 'None' }, { ...SLM, depreciation_method: 'Units of Production' }, { ...SLM, purchase_cost: 0 }, { ...SLM, purchase_date: null }]) {
    assert.equal(depreciationAsOf(a, '2026-12-26').due, 0);
  }
});

test('a life that is not whole years ends with a part year', () => {
  const s = depreciationSchedule({ ...SLM, life_of_asset: 30 });
  assert.deepEqual(s.map((y) => [y.months, y.charge]), [[12, 400], [12, 400], [6, 200]]);
});

test('next month charge follows the method and never passes salvage', () => {
  assert.equal(nextMonthCharge({ purchase_cost: 120000, life_of_asset: 60 }, 0), 2000);
  assert.equal(nextMonthCharge({ purchase_cost: 1000, life_of_asset: 12, salvage_value: 990 }, 9.5), 0.5);
  assert.equal(nextMonthCharge({ purchase_cost: 1000, life_of_asset: 12, salvage_value: 990 }, 10), 0);
  assert.equal(nextMonthCharge(WDV, 200), 13.33);
});
