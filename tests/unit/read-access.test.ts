import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksPrivateField, hidePrivateFields, mayReadRoute, readPlan } from '../../server/lib/read-access';
import type { Area } from '../../server/lib/user-access';

const areas = (...a: Area[]) => new Set<Area>(a);
const can = (mine: Set<Area>, table: string, include?: any) => readPlan(mine, table, include).allowed;

test('a limited user reads pay data only with HR or Finance', () => {
  assert.equal(can(areas('leasing'), 'hrms_payroll_payslips'), false);
  assert.equal(can(areas('leasing'), 'fin_payroll_syncs'), false);
  assert.equal(can(areas('hrms'), 'hrms_payroll_payslips'), true);
  assert.equal(can(areas('finance'), 'hrms_payroll_payslips'), true);
  assert.equal(mayReadRoute(areas('leasing'), '/api/HRMS/employees'), false);
  assert.equal(mayReadRoute(areas('leasing'), '/api/accounting/payroll-runs'), false);
});

test('self-service gives a person their own rows and the shared lists', () => {
  assert.deepEqual(readPlan(areas('ess'), 'hrms_payroll_payslips', undefined), { allowed: true, ownRowsOnly: true });
  assert.deepEqual(readPlan(areas('ess'), 'hrms_leave_types', undefined), { allowed: true, ownRowsOnly: false });
  assert.equal(can(areas('ess'), 'hrms_payroll_cycles'), false);
  assert.equal(can(areas('ess'), 'fin_vouchers'), false);
});

test('data the background of every working page loads stays readable', () => {
  for (const t of ['fin_vouchers', 'leases', 'customers', 'fin_pdc_register', 'units', 'properties']) assert.equal(can(areas('maintenance'), t), true, t);
  assert.equal(mayReadRoute(areas('procurement'), '/api/accounting/trial-balance'), true);
  assert.equal(can(areas('leasing'), 'proc_purchase_orders'), false);
});

test('a relation cannot be used to reach refused data', () => {
  assert.equal(can(areas('leasing'), 'employees', { hrms_payroll_payslips: true }), false);
});

test('pay, bank and ID details of employees are blanked and cannot be searched', () => {
  const row = { id: '1', first_name: 'A', basic_salary: 9, iban: 'x', employees: [{ iban: 'y', first_name: 'B' }] };
  assert.deepEqual(hidePrivateFields('employees', [row])[0], { id: '1', first_name: 'A', basic_salary: null, iban: null, employees: [{ iban: null, first_name: 'B' }] });
  assert.equal(hidePrivateFields('vendor_bank_details', { iban: 'z' }).iban, 'z');
  assert.equal(asksPrivateField('employees', { basic_salary: { gt: 5 } }, undefined), true);
  assert.equal(asksPrivateField('employees', { first_name: 'A' }, undefined), false);
});
