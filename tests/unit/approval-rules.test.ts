import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvesDocument, cleanSteps, progress } from '../../server/lib/approval-rules';

const steps = [
  { id: 's1', name: 'Manager', approver_ids: ['a'], min_amount: 0 },
  { id: 's2', name: 'Finance', approver_ids: ['b'], min_amount: 5000 },
];
const ok = (step_id: string, amount: number) => ({ step_id, decision: 'APPROVED', amount });
const no = (step_id: string, amount: number) => ({ step_id, decision: 'REJECTED', amount });

test('steps run in order, and steps above the amount are skipped', () => {
  assert.equal(progress(steps, [], 9000).next?.id, 's1');
  assert.equal(progress(steps, [ok('s1', 9000)], 9000).next?.id, 's2');
  assert.equal(progress(steps, [ok('s1', 9000), ok('s2', 9000)], 9000).next, null);
  assert.equal(progress(steps, [ok('s1', 4999)], 4999).next, null);
  assert.equal(progress(steps, [], 5000).required.length, 2);
});

test('a changed amount or a rejection starts the approval again', () => {
  assert.equal(progress(steps, [ok('s1', 9000)], 90000).next?.id, 's1');
  assert.equal(progress(steps, [ok('s1', 9000), no('s2', 9000)], 9000).next?.id, 's1');
});

test('steps are validated', () => {
  assert.throws(() => cleanSteps([]), /at least one approval step/);
  assert.throws(() => cleanSteps([{ name: 'x', approver_ids: [] }]), /at least one approver/);
  assert.throws(() => cleanSteps([{ name: 'x', approver_ids: ['a'], min_amount: -1 }]), /zero or more/);
  assert.throws(() => cleanSteps([{ name: 'x', approver_ids: ['a'], min_amount: 100 }]), /minimum amount of 0/);
  const [s] = cleanSteps([{ name: ' ', approver_ids: ['a', 'a'] }]);
  assert.equal(s.name, 'Step 1');
  assert.deepEqual(s.approver_ids, ['a']);
  assert.match(s.id, /^[0-9a-f-]{36}$/);
});

test('generic writes that would approve a document are recognised', () => {
  assert.equal(approvesDocument('proc_purchase_orders', { status: 'APPROVED' }), 'PURCHASE_ORDER');
  assert.equal(approvesDocument('proc_purchase_orders', { status: { set: 'closed' } }), 'PURCHASE_ORDER');
  assert.equal(approvesDocument('proc_purchase_requests', [{ remarks: 'x' }, { status: 'APPROVED' }]), 'PURCHASE_REQUEST');
  assert.equal(approvesDocument('proc_rfx', { proc_purchase_requests: { update: { status: 'APPROVED' } } }), 'PURCHASE_REQUEST');
  assert.equal(approvesDocument('proc_purchase_requests', { status: 'SUBMITTED' }), null);
  assert.equal(approvesDocument('proc_purchase_orders', { remarks: 'APPROVED' }), null);
  assert.equal(approvesDocument('leases', { status: 'APPROVED' }), null);
});
