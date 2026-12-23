import assert from "node:assert/strict";
import test from "node:test";
import { apSettlement } from "../../server/lib/ap-settlement";
import { buildVendorStatementEvents } from "../../src/lib/finance/vendor-statement";

test("a payable invoice's status follows the money paid", () => {
  const s = (receiptsPaid: number, status = "Unpaid", paidAmount = 0) => apSettlement({ total: 100, status, paidAmount, receiptsPaid });
  assert.equal(s(0).status, "Unpaid");
  assert.deepEqual([s(40).status, s(40).remaining], ["Partial", 60]);
  assert.deepEqual([s(100).status, s(100).remaining], ["Paid", 0]);
});

const line = (p: any) => ({ id: "1", date: "2026-12-01", account_code: "21000105", account_name: "ABC Trading", reference: "X", source: "Journal Entry", description: "", debit: 0, credit: 0, ...p });

test("supplier payments show on the statement even when the narration names no invoice", () => {
  const events = buildVendorStatementEvents([
    line({ id: "1", reference: "PIV-2026-000001", credit: 300 }),
    line({ id: "2", reference: "PV-2026-000009", source: "Payment Voucher", description: "Invoice Settlement", debit: 120 }),
    line({ id: "3", account_code: "12000001", account_name: "Bank", credit: 120 }),
  ], [{ invoice_no: "778", vendor: "ABC Trading", voucher_number: "PIV-2026-000001", property: "Bldg A" }]);
  assert.equal(events.length, 2);
  assert.deepEqual([events[0].docType, events[0].invoiceNo, events[0].property], ["AP Invoice", "778", "Bldg A"]);
  assert.deepEqual([events[1].docType, events[1].vendorName, events[1].debit], ["Payment Voucher", "ABC Trading", 120]);
});

test("an invoice over several properties is split, and the split adds up", () => {
  const events = buildVendorStatementEvents([line({ reference: "PIV-1", credit: 300 })],
    [{ invoice_no: "9", vendor: "ABC Trading", voucher_number: "PIV-1", lines: [{ account: "Repairs", property: "A", amount: 100 }, { account: "Repairs", property: "B", amount: 200 }] }]);
  assert.deepEqual(events.map((e) => [e.property, e.credit]), [["A", 100], ["B", 200]]);
});
