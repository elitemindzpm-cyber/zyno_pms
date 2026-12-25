import test from "node:test";
import assert from "node:assert/strict";
import { creditsByInvoice, isRentInvoiceEvent, takeCredit } from "../../server/lib/vacate-reversal";

test("an invoice already cancelled by a credit note is not reversed again", () => {
  const credited = creditsByInvoice([{ linked_invoice: "INV-1", amount: "7500" }]);
  assert.equal(takeCredit(credited, "INV-1", 7500), 0);
});

test("a part credit reduces the reversal, and other invoices are untouched", () => {
  const credited = creditsByInvoice([{ linked_invoice: "INV-1", amount: "500" }, { linked_invoice: "INV-1", amount: "250.5" }]);
  assert.equal(takeCredit(credited, "INV-1", 7750), 6999.5);
  assert.equal(takeCredit(credited, "INV-2", 4800), 4800);
});

test("one credit is used only once", () => {
  const credited = creditsByInvoice([{ linked_invoice: "INV-1", amount: 1000 }]);
  assert.equal(takeCredit(credited, "INV-1", 600), 0);
  assert.equal(takeCredit(credited, "INV-1", 600), 200);
});

test("only standing rent invoices are reversed, never journals", () => {
  assert.equal(isRentInvoiceEvent({ source_type: "RENT_INVOICE" }, {}), true);
  assert.equal(isRentInvoiceEvent({ source_type: "MANUAL_VOUCHER" }, { accounting_origin: "RENT_INVOICE" }), true);
  assert.equal(isRentInvoiceEvent({ source_type: "MANUAL_VOUCHER" }, {}), false);
  assert.equal(isRentInvoiceEvent({ source_type: "MANUAL_VOUCHER" }, { accounting_origin: "REVERSAL" }), false);
  assert.equal(isRentInvoiceEvent({ source_type: "RENT_INVOICE", reversed_by_event_id: "x" }, {}), false);
});
