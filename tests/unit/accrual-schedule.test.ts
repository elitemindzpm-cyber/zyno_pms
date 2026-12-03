import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAccrualSchedule } from '../../server/lib/accrual-schedule.ts';

test('Monthly full-year accrual splits equally with month-end dates and period suffix', () => {
  const res = buildAccrualSchedule({
    frequency: 'Monthly',
    period_from: '2027-01-01',
    period_to: '2027-12-31',
    total_amount: 12000,
    description: 'Monthly Rent for OA20',
  });

  assert.equal(res.lines.length, 12);
  assert.equal(res.total_days, 360);
  assert.equal(res.lines[0].posting_date, '2027-01-31');
  assert.equal(res.lines[1].posting_date, '2027-02-28');
  assert.equal(res.lines[11].posting_date, '2027-12-31');
  assert.equal(res.lines[0].description, 'Monthly Rent for OA20 – Jan 2027');
  assert.equal(res.lines[11].description, 'Monthly Rent for OA20 – Dec 2027');
  for (const l of res.lines) {
    assert.equal(l.days_count, 30);
    assert.equal(l.amount, 1000);
  }
});

test('Rounding remainder is adjusted on the last installment so total matches exactly', () => {
  const res = buildAccrualSchedule({
    frequency: 'Monthly',
    period_from: '2027-01-01',
    period_to: '2027-12-31',
    total_amount: 10000,
    description: 'Annual Maintenance',
  });

  assert.equal(res.lines.length, 12);
  for (let i = 0; i < 11; i += 1) {
    assert.equal(res.lines[i].amount, 833.33);
  }
  assert.equal(res.lines[11].amount, 833.37);
  const sum = Math.round(res.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  assert.equal(sum, 10000);
});

test('Partial start/end months pro-rate on a 30-day month basis', () => {
  // Jan 16-31 = 15 days (30 - 16 + 1), Feb 1-28 = 30 days, ..., Dec 1-31 = 30 days => 345 days
  const res = buildAccrualSchedule({
    frequency: 'Monthly',
    period_from: '2027-01-16',
    period_to: '2027-12-31',
    total_amount: 11500,
    description: 'Rent OA20',
  });

  assert.equal(res.lines.length, 12);
  assert.equal(res.total_days, 345);
  assert.equal(res.lines[0].days_count, 15);
  assert.equal(res.lines[0].amount, 500);
  assert.equal(res.lines[0].posting_date, '2027-01-31');
  for (let i = 1; i < 12; i += 1) {
    assert.equal(res.lines[i].days_count, 30);
    assert.equal(res.lines[i].amount, 1000);
  }

  // Mid-month to mid-month: Jan 16-31 (15d) + Feb 1-15 (15d) => 30d total, 50/50 split
  const mid = buildAccrualSchedule({
    frequency: 'Monthly',
    period_from: '2027-01-16',
    period_to: '2027-02-15',
    total_amount: 2000,
    description: 'Split Rent',
  });
  assert.equal(mid.lines.length, 2);
  assert.equal(mid.lines[0].days_count, 15);
  assert.equal(mid.lines[1].days_count, 15);
  assert.equal(mid.lines[0].amount, 1000);
  assert.equal(mid.lines[1].amount, 1000);
});

test('Quarterly and Yearly frequencies group months and use quarter/year month-end dates', () => {
  const q = buildAccrualSchedule({
    frequency: 'Quarterly',
    period_from: '2027-01-01',
    period_to: '2027-12-31',
    total_amount: 12000,
    description: 'Quarterly Insurance',
  });
  assert.equal(q.lines.length, 4);
  assert.deepEqual(
    q.lines.map((l) => l.posting_date),
    ['2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31'],
  );
  assert.equal(q.lines[0].description, 'Quarterly Insurance – Jan–Mar 2027');
  assert.equal(q.lines[3].amount, 3000);

  const y = buildAccrualSchedule({
    frequency: 'Yearly',
    period_from: '2028-01-01',
    period_to: '2028-12-31',
    total_amount: 24000,
    description: 'Annual License',
  });
  assert.equal(y.lines.length, 1);
  assert.equal(y.total_days, 360);
  assert.equal(y.lines[0].posting_date, '2028-12-31');
  assert.equal(y.lines[0].amount, 24000);
  assert.equal(y.lines[0].description, 'Annual License – Jan–Dec 2028');
});

test('Validation rejects inverted dates, zero amounts, and invalid frequency', () => {
  assert.throws(
    () =>
      buildAccrualSchedule({
        frequency: 'Monthly',
        period_from: '2027-05-01',
        period_to: '2027-04-30',
        total_amount: 1000,
        description: 'Invalid',
      }),
    /Period To/,
  );

  assert.throws(
    () =>
      buildAccrualSchedule({
        frequency: 'Weekly',
        period_from: '2027-01-01',
        period_to: '2027-01-31',
        total_amount: 1000,
        description: 'Invalid',
      }),
    /Invalid frequency/,
  );

  assert.throws(
    () =>
      buildAccrualSchedule({
        frequency: 'Monthly',
        period_from: '2027-01-01',
        period_to: '2027-01-31',
        total_amount: 0,
        description: 'Zero',
      }),
    /greater than zero/,
  );
});
