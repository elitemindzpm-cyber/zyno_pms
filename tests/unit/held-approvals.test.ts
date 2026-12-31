import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runApproval, TrialPassed, withApproval, type ApprovalRun } from '../../server/lib/approval-run';
import { ledgerDate } from '../../server/services/held-approvals';
import { isHeldType } from '../../server/lib/approval-rules';

/** Stands in for a database transaction: commits only when the body finishes. */
const transact = async (fn: (tx: any) => Promise<any>) => {
  const { body, done } = withApproval(fn);
  const r = await body({});
  done();
  return r;
};

test('without an approval a transaction runs unchanged', async () => {
  assert.equal(await transact(async () => 'saved'), 'saved');
});

test('a trial never commits', async () => {
  const run: ApprovalRun = { trial: true };
  await assert.rejects(runApproval(run, () => transact(async () => 'saved')), TrialPassed);
  assert.equal(run.committed, undefined);
});

test('the decision is saved inside the first transaction only', async () => {
  const steps: string[] = [];
  const run: ApprovalRun = { trial: false, before: async () => { steps.push('lock'); }, after: async () => { steps.push('decision'); } };
  await runApproval(run, async () => {
    await transact(async () => { steps.push('entry'); });
    await transact(async () => { steps.push('later work'); });
  });
  assert.deepEqual(steps, ['lock', 'entry', 'decision', 'later work']);
  assert.equal(run.committed, true);
});

test('when the decision cannot be saved, the entry is not committed', async () => {
  const run: ApprovalRun = { trial: false, after: async () => { throw new Error('refused'); } };
  await assert.rejects(runApproval(run, () => transact(async () => 'saved')), /refused/);
  assert.equal(run.committed, undefined);
});

test('the ledger date of the approver', () => {
  assert.equal(ledgerDate(undefined, '2026-12-01'), '2026-12-01');
  assert.equal(ledgerDate('2026-12-20', '2026-12-01'), '2026-12-20');
  for (const bad of ['2026-02-30', '2026-13-01', '20/12/2026']) assert.throws(() => ledgerDate(bad, '2026-12-01'), /valid ledger date/);
});

test('invoices, payments and leases are held; purchase documents are not', () => {
  assert.ok(isHeldType('LEASE') && isHeldType('SUPPLIER_PAYMENT') && isHeldType('SUPPLIER_INVOICE'));
  assert.equal(isHeldType('PURCHASE_ORDER'), false);
});
