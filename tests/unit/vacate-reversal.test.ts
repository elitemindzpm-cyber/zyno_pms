import test from "node:test";
import assert from "node:assert/strict";
import { creditNoteProblem, creditsByInvoice, isRentInvoiceEvent, takeCredit } from "../../server/lib/vacate-reversal";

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

test("rent reversed at move-out cannot be credited again", () => {
  const base = { invoiceNo: "INV-1", invoiceAmount: 7500, credited: 0, journals: ["JV-1"] };
  assert.match(creditNoteProblem({ ...base, reversed: 7500, amount: 7500 }) || "", /JV-1.*Nothing is left/);
  assert.match(creditNoteProblem({ ...base, reversed: 4000, amount: 3500.01 }) || "", /At most QAR 3,500/);
  assert.equal(creditNoteProblem({ ...base, reversed: 4000, amount: 3500 }), null);
  assert.match(creditNoteProblem({ ...base, reversed: 4000, credited: 3000, amount: 1000 }) || "", /At most QAR 500/);
});

test("credit notes are unaffected when no move-out reversed the invoice", () => {
  assert.equal(creditNoteProblem({ invoiceNo: "INV-1", invoiceAmount: 7500, reversed: 0, credited: 7500, amount: 500, journals: [] }), null);
});
