import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveBankTrialBalanceMatch,
  isManualJournalVoucher,
  resolvePropertyUuid,
  computePdcTotals,
} from '../../src/lib/finance/finance-reconciliation';

test('resolveBankTrialBalanceMatch prefers exact gl_code over fuzzy account_title match', () => {
  const tb = [
    { code: '12000001', name: 'CBQ Bank - Commercial Bank of Qatar', balance: -36000 },
    { code: '12000002', name: 'Dukhan Bank - Al Ameen Dukhan (ORYX)', balance: -100 },
    { code: '12000003', name: 'QNB Bank - QNB Bank 1', balance: 0 },
  ];

  // CBQ Bank 1 points to 12000001 -> gets -36000
  const cbq1 = resolveBankTrialBalanceMatch(
    { gl_code: '12000001', account_title: 'CBQ Bank 1' },
    tb,
    '12000001',
  );
  assert.equal(cbq1?.code, '12000001');
  assert.equal(cbq1?.balance, -36000);

  // Commercial Bank of Qatar points to 12000002 -> must NOT hijack 12000001 by name substring!
  const cbq2 = resolveBankTrialBalanceMatch(
    { gl_code: '12000002', account_title: 'Commercial Bank of Qatar' },
    tb,
    '12000001',
  );
  assert.equal(cbq2?.code, '12000002');
  assert.equal(cbq2?.balance, -100);

  // Fallback by title works only when gl_code is empty
  const noGl = resolveBankTrialBalanceMatch(
    { gl_code: null, account_title: 'Commercial Bank of Qatar' },
    tb,
  );
  assert.equal(noGl?.code, '12000001');
});

test('isManualJournalVoucher shows manual JVs and excludes rent invoices & PDC automation entries', () => {
  assert.equal(
    isManualJournalVoucher({
      voucher_no: 'VCH-JOU-3694',
      voucher_type: 'Journal Voucher',
      source_type: 'FINANCE_VOUCHER',
      name: 'Rent to Landlord - MG90',
    }),
    true,
  );
  assert.equal(
    isManualJournalVoucher({
      voucher_no: 'VCH-JOU-7390',
      voucher_type: 'Journal Voucher',
      source_type: 'FINANCE_VOUCHER',
      name: 'Bank Charges',
    }),
    true,
  );

  // Exclude system rent invoices & PDC automation rows
  assert.equal(
    isManualJournalVoucher({
      voucher_no: 'INV-2026-10-001',
      voucher_type: 'Journal Voucher',
      source_type: 'RENT_INVOICE',
      name: 'Rent accrual',
    }),
    false,
  );
  assert.equal(
    isManualJournalVoucher({
      voucher_no: 'VCH-PDC-REC-1000010',
      voucher_type: 'Journal Voucher',
      source_type: 'PDC_EVENT',
      name: 'PDC Received – 1000010 – OS40-01',
    }),
    false,
  );
  assert.equal(
    isManualJournalVoucher({
      voucher_no: 'EVT-ABC123',
      voucher_type: 'Journal Voucher',
      source_type: 'MANUAL_VOUCHER',
      name: 'PDC Received – 1000055 – MG90-02',
    }),
    false,
  );
});

test('resolvePropertyUuid maps building title/code to UUID and leaves Corporate/Head Office untagged', () => {
  const props = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Al Ameen Residence 90', property_code: 'MG90' },
    { id: '22222222-2222-4222-8222-222222222222', title: 'Al Ameen Residence 40', property_code: 'OS40' },
  ];

  assert.equal(
    resolvePropertyUuid('Al Ameen Residence 90', props),
    '11111111-1111-4111-8111-111111111111',
  );
  assert.equal(
    resolvePropertyUuid('MG90', props),
    '11111111-1111-4111-8111-111111111111',
  );
  assert.equal(resolvePropertyUuid('Head Office', props), undefined);
  assert.equal(resolvePropertyUuid('All / Corporate', props), undefined);
});

test('computePdcTotals excludes Cancelled/Returned/Replaced cheques and SCHEDULED slots from active total', () => {
  const result = computePdcTotals([
    { amount: 5000, status: 'In Hand' },
    { amount: 10000, status: 'Deposited' },
    { amount: 5000, status: 'Cancelled' },
    { amount: 3000, status: 'Returned' },
    { amount: 4500, status: 'SCHEDULED' },
  ]);

  assert.equal(result.activeTotal, 15000);
  assert.equal(result.activeCount, 2);
  assert.equal(result.excludedCount, 3);
  assert.equal(result.grossTotal, 27500);
});
