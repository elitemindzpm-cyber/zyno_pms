import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assetCategoryOptions, assetSubcategoryOptions } from '../../src/lib/asset-categories';
import { parseStoredObject } from '../../src/lib/stored-json';

const lists = { role: [{ id: 'role-1', name: 'Admin' }] };
const assets = [
  { category: 'HVAC', subcategory: 'Split A/C' },
  { category: 'Appliances', subcategory: 'Refrigerator' },
  { category: 'Office Equipment', subcategory: null },
];
const subMaster = [
  { id: '1', name: 'Laptop', extra: { category: 'IT Equipments' } },
  { id: '2', name: 'Chiller', extra: { category: 'HVAC' } },
];

test('a saved master list is read whether it was encoded once or twice', () => {
  assert.deepEqual(parseStoredObject(JSON.stringify(lists)), lists);
  assert.deepEqual(parseStoredObject(JSON.stringify(JSON.stringify(lists))), lists);
});

test('missing or unreadable saved values give an empty object', () => {
  assert.deepEqual(parseStoredObject(null), {});
  assert.deepEqual(parseStoredObject('not json'), {});
  assert.deepEqual(parseStoredObject(JSON.stringify('plain text')), {});
});

test('category options combine the master and assets without repeats', () => {
  assert.deepEqual(assetCategoryOptions(['IT Equipments', 'hvac'], assets), ['Appliances', 'hvac', 'IT Equipments', 'Office Equipment']);
});

test('subcategory options follow the chosen category', () => {
  assert.deepEqual(assetSubcategoryOptions(subMaster, assets, 'HVAC'), ['Chiller', 'Split A/C']);
  assert.deepEqual(assetSubcategoryOptions(subMaster, assets, 'IT Equipments'), ['Laptop']);
  assert.equal(assetSubcategoryOptions(subMaster, assets).length, 4);
});
