import assert from "node:assert/strict";
import test from "node:test";
import { defaultSchedule, describeSchedule, newSplit, scheduleAmounts, scheduleError } from "../../src/lib/payment-schedule";
import { assertChangeAllowed, assertModulePeriodOpen, isWorkflowOnly } from "../../server/lib/module-periods";

test("split payments must add up to 100% and their amounts to the order total", () => {
  const lines = [newSplit({ stage: "Advance", percent: 33.33 }), newSplit({ stage: "On dispatch", percent: 33.33 }), newSplit({ stage: "On delivery", percent: 33.34, mode: "Cheque" })];
  assert.equal(scheduleError(lines), null);
  assert.equal(Math.round(scheduleAmounts(lines, 100.01).reduce((s, n) => s + n, 0) * 100) / 100, 100.01);
  assert.match(describeSchedule(lines), /33\.33% Advance \(Immediate, Bank Transfer\).*On delivery \(Immediate, Cheque\)/);
  assert.match(String(scheduleError(lines.slice(0, 2))), /66\.66%/);
  assert.equal(scheduleError(defaultSchedule()), null);
});

const lockDb = (status: string) => ({
  module_period_locks: { findFirst: async ({ where }: any) => (where.module === "PROCUREMENT" && where.year === 2026 && where.month === 10 ? { status } : null) },
});

test("a closed month refuses only its own department's entries", async () => {
  await assert.rejects(assertModulePeriodOpen("PROCUREMENT", "2026-10-05", lockDb("Closed")), /Procurement is closed for 2026-10/);
  await assertModulePeriodOpen("PROCUREMENT", "2026-11-05", lockDb("Closed"));
  await assertModulePeriodOpen("LEASING", "2026-10-05", lockDb("Closed"));
  await assertModulePeriodOpen("PROCUREMENT", "2026-10-05", lockDb("Open"));
});

test("before the migration is applied nothing is closed", async () => {
  await assertModulePeriodOpen("HR", "2026-10-05", {});
  await assertModulePeriodOpen("HR", "2026-10-05", { module_period_locks: { findFirst: async () => { throw Object.assign(new Error("no table"), { code: "P2021" }); } } });
});

test("approving an old document is not a backdated entry; changing its amount is", async () => {
  assert.equal(isWorkflowOnly({ status: "APPROVED", updated_at: "x" }), true);
  assert.equal(isWorkflowOnly({ total_amount: 5 }), false);
  const model = { findMany: async () => { throw new Error("should not be read"); } };
  await assertChangeAllowed("proc_purchase_orders", model, { id: "1" }, { status: "APPROVED" });
  await assertChangeAllowed("leases", model, { id: "1" }, { rental_amount: 10 });
});

test("dates show as dd-mm-yyyy and other text is left alone", async () => {
  const { showDate } = await import("../../src/lib/date-utils");
  assert.equal(showDate("2026-12-05"), "05-12-2026");
  assert.equal(showDate("2026-12-05T21:30:00.000Z").slice(2), "-12-2026");
  assert.equal(showDate("—"), "—");
  assert.equal(showDate(null), "");
});
