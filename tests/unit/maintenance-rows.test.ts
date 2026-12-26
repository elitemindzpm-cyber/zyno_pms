import test from 'node:test';
import assert from 'node:assert/strict';
import { ppmScheduleFromRow, technicianFromRow, workOrderFromRow, workOrderToRow } from '../../src/lib/maintenance-rows';

// As the API returns it: Decimals are strings, most columns are empty.
const row = {
  id: 'WO-2026-001', wo_number: 'WO-2026-001', ticket_id: 'T-6672', property: 'Al Ameen Residence 96', unit_ref: null,
  title: 'Water Leakage', category: 'Electrician', priority: 'medium', status: 'in_progress', assigned_to: null,
  scheduled_date: null, completed_date: null, estimated_cost: '0', actual_cost: '0', budget_head_code: null, notes: null,
};

test('a stored work order has a numeric total for the Work Orders page', () => {
  assert.equal(workOrderFromRow(row).totalCost, 0);
  assert.equal(workOrderFromRow({ ...row, estimated_cost: '350.5' }).totalCost, 350.5);
  assert.equal(workOrderFromRow({ ...row, estimated_cost: '350', actual_cost: '400' }).totalCost, 400);
});

test('opening the page and saving back does not change the stored order', () => {
  const full = {
    ...row, unit_ref: 'Flat 4', assigned_to: 'Technician A', scheduled_date: '2026-12-20T00:00:00.000Z',
    estimated_cost: '350', actual_cost: '400', budget_head_code: 'BH-1', notes: 'Fix leak',
  };
  assert.deepEqual(workOrderToRow(workOrderFromRow(full)), { ...full, scheduled_date: '2026-12-20', estimated_cost: 350, actual_cost: 400 });
});

test('a new work order keeps its cost, unit, assignee and date', () => {
  const saved = workOrderToRow({ id: 'WO-2026-002', title: 'AC', unitRef: 'Flat 9', technicianName: 'Technician B', scheduledDate: '2026-12-26', totalCost: 250 });
  assert.equal(saved.estimated_cost, 250);
  assert.equal(saved.actual_cost, 0);
  assert.equal(saved.unit_ref, 'Flat 9');
  assert.equal(saved.assigned_to, 'Technician B');
  assert.equal(saved.scheduled_date, '2026-12-26');
});

test('a total changed on screen is saved as the actual cost', () => {
  const saved = workOrderToRow({ ...workOrderFromRow({ ...row, estimated_cost: '350' }), totalCost: 500 });
  assert.equal(saved.estimated_cost, 350);
  assert.equal(saved.actual_cost, 500);
});

test('PPM schedules and technicians have the fields their tabs render', () => {
  const ppm = ppmScheduleFromRow({ id: 'p1', title: 'Chiller', next_due_date: '2027-01-10T00:00:00.000Z', status: 'scheduled' });
  assert.equal(ppm.estimatedCost, 0);
  assert.deepEqual(ppm.checklist, []);
  assert.equal(ppm.nextDueDate, '2027-01-10');
  assert.equal(technicianFromRow({ id: 't1', name: 'A', status: 'available', active_jobs: 2 }).activeWorkload, 2);
});
