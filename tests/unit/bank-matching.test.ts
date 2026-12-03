import test from 'node:test';
import assert from 'node:assert/strict';
import { matchBankFromList } from '../../server/services/leases';

const SAMPLE_BANKS = [
  { id: 2, code: 'CBQ', name: 'CBQ Bank' },
  { id: 3, code: 'QNB', name: 'QNB Bank' },
  { id: 4, code: 'DBN', name: 'Dukhan Bank' },
  { id: 5, code: 'DOHA-BANK', name: 'Doha Bank' },
  { id: 8, code: 'QATAR-NATIONAL-BANK-QNB', name: 'Qatar National Bank (QNB)' },
  { id: 9, code: 'QATAR-ISLAMIC-BANK-QIB', name: 'Qatar Islamic Bank (QIB)' },
  { id: 13, code: 'MASRAF-AL-RAYAN', name: 'Masraf Al Rayan' },
];

test('matchBankFromList matches exact names and codes case-insensitively', () => {
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'cbq bank')?.id, 2);
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'QNB')?.id, 3);
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'dbn')?.id, 4);
});

test('matchBankFromList matches parenthetical codes and partial/alias names', () => {
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'Commercial Bank of Qatar (CBQ)')?.id, 2);
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'Qatar National Bank')?.id, 8);
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'Al Rayan Bank')?.id, 13);
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'Dukhan')?.id, 4);
});

test('matchBankFromList returns undefined for blank or unknown banks', () => {
  assert.equal(matchBankFromList(SAMPLE_BANKS, '   '), undefined);
  assert.equal(matchBankFromList(SAMPLE_BANKS, 'Ahlibank'), undefined);
});
