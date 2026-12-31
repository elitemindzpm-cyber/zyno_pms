import test from 'node:test';
import assert from 'node:assert/strict';
import { qty, outstandingQty, shippableQty, receiptError, lineItemType, requestLines, shipmentLines, storeRemark, legacyOrderLines, findOrderLine } from '../../server/lib/procurement-qty';
import { procLineType } from '../../src/lib/procurement/line-type';
import { grnSettlement } from '../../server/lib/ap-settlement';

test('full receipt leaves nothing outstanding; partial and rejected goods stay owed', () => {
  assert.equal(outstandingQty(10, 10), 0);
  assert.equal(outstandingQty(10, 4), 6);
  assert.equal(outstandingQty('10.0000', '4.0000'), 6);
  assert.equal(outstandingQty(5, 7), 0);
});

test('decimal quantities do not leave a remainder', () => {
  assert.equal(qty(0.1 + 0.2), 0.3);
  assert.equal(outstandingQty(0.3, 0.1 + 0.2), 0);
});

test('what can be shipped excludes accepted goods and goods on the way', () => {
  assert.equal(shippableQty(10, 0, 0), 10);
  assert.equal(shippableQty(10, 4, 3), 3);
  assert.equal(shippableQty(10, 4, 6), 0);
});

test('a receipt cannot exceed the balance or be negative', () => {
  assert.equal(receiptError('Lamp', 6, 6, 0), null);
  assert.equal(receiptError('Lamp', 6, 2, 1), null);
  assert.match(receiptError('Lamp', 6, 5, 2) || '', /more than the 6/);
  assert.match(receiptError('Lamp', 6, -1, 0) || '', /negative/);
});

test('screen item types map to the values the database accepts', () => {
  assert.equal(lineItemType('asset'), 'CAPEX');
  assert.equal(lineItemType('maintenance_spare'), 'INVENTORY');
  assert.equal(lineItemType('service', 'CAPEX'), 'CAPEX');
  for (const t of ['asset', 'maintenance_spare', 'consumable', 'service', '']) for (const b of ['CAPEX', 'OPEX', '']) assert.equal(lineItemType(t, b), procLineType(t, b));
  assert.equal(lineItemType(undefined, 'CAPEX'), 'CAPEX');
  assert.equal(lineItemType(undefined), 'OPEX');
});

test('request and shipment items are read from remarks, and bad text gives none', () => {
  assert.equal(requestLines('note\n[LINES_JSON]: [{"itemName":"Lamp","quantity":2}]\nmore')[0].itemName, 'Lamp');
  assert.deepEqual(requestLines('[LINES_JSON]: broken'), []);
  assert.equal(shipmentLines('{"lines":[{"po_line_id":"a","quantity":1}]}').length, 1);
  assert.deepEqual(shipmentLines('plain text'), []);
});

test('store names are cleaned before they are saved', () => {
  assert.equal(storeRemark('  Main \n Store '), 'Store: Main Store');
  assert.equal(storeRemark(''), null);
});

test('an order saved without items takes those of its request, or one lot', () => {
  const asked = legacyOrderLines({ total_amount: 90 }, '[LINES_JSON]: [{"itemName":"Lamp","quantity":2}]');
  assert.equal(asked[0].itemName, 'Lamp');
  const lot = legacyOrderLines({ total_amount: 90, property_id: 'p1' }, null);
  assert.deepEqual([lot.length, lot[0].quantity, lot[0].unitRate, lot[0].propertyId], [1, 1, 90, 'p1']);
});

test('an order line is found by id or by its line number', () => {
  const lines = [{ id: 'a', line_no: 1 }, { id: 'b', line_no: 2 }];
  assert.equal(findOrderLine(lines, 'b')?.id, 'b');
  assert.equal(findOrderLine(lines, 'line:1')?.id, 'a');
  assert.equal(findOrderLine(lines, 'line:9'), undefined);
  assert.equal(findOrderLine(lines, ''), undefined);
});

test('a GRN counts payments made on it or on an invoice generated from it, once', () => {
  assert.deepEqual(grnSettlement(5, 'APPROVED', 0, [{ status: 'DRAFT' }]), { paid: 0, remaining: 5, status: 'Unpaid' });
  assert.deepEqual(grnSettlement(5, 'APPROVED', 2, [{ status: 'PARTIAL', paid_amount: 2 }]), { paid: 2, remaining: 3, status: 'Partial' });
  assert.equal(grnSettlement(5, 'APPROVED', 0, [{ status: 'PAID' }]).remaining, 0);
  assert.equal(grnSettlement(5, 'CLOSED', 0).remaining, 0);
});

import { returnError } from "../../server/lib/procurement-qty";

test("only what was accepted, not yet returned and still in store can go back", () => {
  assert.equal(returnError("Pipe", 10, 4, 6, null), null);
  assert.match(returnError("Pipe", 10, 4, 7, null)!, /only 6/);
  assert.match(returnError("Pipe", 10, 0, 5, 3)!, /already been issued/);
  assert.match(returnError("Pipe", 10, 0, 1.5, 10)!, /whole numbers/);
});
