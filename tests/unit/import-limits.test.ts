import test from 'node:test';
import assert from 'node:assert/strict';
import { batchForHistory, forEachLimited, inChunks, matchByCode, maxImportRows } from '../../src/lib/excel-import/import-limits';

test('assets allow 20,000 rows; other imports keep 5,000', () => {
  assert.equal(maxImportRows('asset'), 20000);
  assert.equal(maxImportRows('lease'), 5000);
});

test('a large batch keeps only its problem rows in history and leaves the original alone', () => {
  const rec = (i: number, bad: boolean) => ({ excelRowNumber: i, status: bad ? 'FAILED' : 'SUCCESS', errors: bad ? [{}] : [], normalizedData: { a: 1 }, rawRowData: { a: 1 } });
  const big: any = { records: Array.from({ length: 1500 }, (_, i) => rec(i, i % 2 === 0)) };
  const kept = batchForHistory(big);
  assert.equal(kept.records.length, 500);
  assert.ok(kept.recordsTrimmed && kept.records.every((r) => r.errors.length));
  assert.equal(big.records.length, 1500);
  assert.deepEqual(big.records[0].normalizedData, { a: 1 });
  const small: any = { records: big.records.slice(0, 1000) };
  assert.equal(batchForHistory(small), small);
});

test('every item runs once and never more than the limit at a time', async () => {
  let running = 0, most = 0;
  const seen: number[] = [];
  await forEachLimited(Array.from({ length: 50 }, (_, i) => i), 4, async (i) => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 1));
    seen.push(i); running--;
  });
  assert.equal(most, 4);
  assert.deepEqual(seen.sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i));
  await forEachLimited([], 4, async () => assert.fail());
});

test('codes match exactly first, and a partial code only when one row fits', () => {
  const rows = [{ c: 'Bin Omran 10' }, { c: 'Bin Omran 1' }, { c: 'BK96' }];
  assert.equal(matchByCode(rows, 'c', 'bin omran 1'), rows[1]);
  assert.equal(matchByCode(rows, 'c', 'K96'), rows[2]);
  assert.equal(matchByCode(rows, 'c', 'Bin'), undefined);
  assert.equal(matchByCode(rows, 'c', ' '), undefined);
  assert.deepEqual(inChunks([1, 2, 3], 2), [[1, 2], [3]]);
});
