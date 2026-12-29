import { test } from "node:test";
import assert from "node:assert/strict";
import { buildApAgeingItems, type ApInvoiceRow, type ApLedgerLine } from "../../server/lib/ap-ageing";
import { buildVendorStatementEvents } from "../../src/lib/finance/vendor-statement";
import { ledgersByMonth } from "../../src/lib/finance/pnl-matrix";

const bill = (voucherNumber: string, date: string, credit: number): ApLedgerLine => ({
  accountCode: "21000117", accountName: "Ooredoo", voucherNumber, date, debit: 0, credit,
});
const payment = (voucherNumber: string, date: string, debit: number): ApLedgerLine => ({
  accountCode: "21000117", accountName: "Ooredoo", voucherNumber, date, debit, credit: 0,
});
const invoice = (id: string, voucherNumber: string, amount: number): ApInvoiceRow => ({
  id, invoiceNo: `INV-${id}`, vendor: "Ooredoo", property: "P", voucherNumber, invoiceDate: "2026-11-01", dueDate: "2026-11-01", amount, paid: 0, status: "Unpaid",
});
const total = (items: Array<{ out: number }>) => Math.round(items.reduce((s, i) => s + i.out, 0) * 100) / 100;

test("payable ageing counts a payment made on account, oldest bills first", () => {
  const items = buildApAgeingItems(
    [bill("A", "2026-10-01", 7061), bill("B", "2026-10-01", 730), bill("C", "2026-10-01", 3714), payment("PV", "2026-10-08", 11505), bill("D", "2026-11-01", 3166), bill("E", "2026-11-01", 7915.32)],
    [], [], "2026-12-29",
  );
  assert.equal(total(items), 11081.32);
  assert.deepEqual(items.map((i) => i.invoiceNo), ["D", "E"]);
});

test("a payment against a chosen invoice pays that invoice, and settling a part-paid one is not offered", () => {
  const items = buildApAgeingItems(
    [bill("A", "2026-10-01", 100), bill("B", "2026-11-01", 200), payment("PV", "2026-11-05", 200), payment("PV2", "2026-11-06", 40)],
    [invoice("1", "A", 100), invoice("2", "B", 200)],
    [{ voucherNumber: "PV", invoiceNumber: "INV-2", amount: 200 }],
    "2026-12-29",
  );
  assert.deepEqual(items.map((i) => [i.invoiceNo, i.out, i.canQuickSettle]), [["INV-1", 60, false]]);
});

test("money paid with no bill to take it shows as a negative advance", () => {
  const items = buildApAgeingItems([payment("PV", "2026-10-08", 500)], [], [], "2026-12-29");
  assert.deepEqual(items.map((i) => [i.invoiceNo, i.out]), [["Advance paid", -500]]);
});

test("vendor statement shares an unallocated payment over the properties it paid", () => {
  const line = (id: string, extra: object) => ({ id, date: "2026-10-01", account_code: "21000117", account_name: "Ooredoo", reference: id, source: "Journal Voucher", description: "d", debit: 0, credit: 0, ...extra });
  const events = buildVendorStatementEvents([
    line("a", { credit: 100, property_name: "One" }),
    line("b", { date: "2026-10-02", credit: 100, property_name: "Two" }),
    line("p", { date: "2026-10-03", debit: 150, source: "Payment Voucher", narration: "Ooredoo Payment" }),
  ], []);
  const pay = events.find((e) => e.refNo === "p")!;
  assert.deepEqual(pay.shares, { One: 100, Two: 50 });
  assert.equal(pay.description, "Ooredoo Payment");
});

test("month-wise P&L keeps each month's ledgers apart", () => {
  const tx = (date: string, debit: number, credit: number, account_type = "Expenses") => ({ date, debit, credit, account_type, account_code: "51", account_name: "Cost" });
  const columns = ledgersByMonth([tx("2026-10-05", 10, 0), tx("2026-11-01", 20, 0), tx("2026-11-02", 0, 5), tx("2026-09-01", 99, 0), tx("2026-10-09", 7, 0, "Assets")], ["2026-10", "2026-11"]);
  assert.deepEqual(columns.map((c) => c.ledgers.map((l) => l.amount)), [[10], [15]]);
});
