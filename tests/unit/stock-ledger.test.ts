import assert from "node:assert/strict";
import test from "node:test";
import { stockMovements, stockPosition } from "../../src/lib/stock-ledger";
import { guardedChanges } from "../../server/lib/work-order-guard";

const movements = stockMovements(
  [
    { code: "ITM-052", quantity: "5", date: "2026-10-27", grnNumber: "GRN-2" },
    { code: "ITM-052", quantity: "6", date: "2026-10-27", grnNumber: "GRN-2" },
  ],
  [{ code: "ITM-052", quantity: 3, date: "2026-11-05T12:00:00.000Z", workOrder: "WO-2026-001" }],
);

test("stock on a date takes later movements back out of today's quantity", () => {
  assert.equal(stockPosition("ITM-052", 8, movements, "2026-10-26").onHand, 0);
  assert.equal(stockPosition("ITM-052", 8, movements, "2026-10-27").onHand, 11);
  assert.equal(stockPosition("ITM-052", 8, movements, "2026-11-05").onHand, 8);
  assert.equal(stockPosition("ITM-052", 8, movements).issued, 3);
  assert.equal(stockPosition("ITM-052", 8, movements).opening, 0);
});

test("stock no document accounts for is shown as an opening balance", () => {
  const position = stockPosition("ITM-052", 10, movements, "2026-10-01");
  assert.equal(position.opening, 2);
  assert.equal(position.onHand, 2);
});

test("an item with nothing received or issued has no movements", () => {
  assert.deepEqual(stockPosition("ITM-001", 0, movements).movements, []);
});

test("an old page cannot reopen a closed work order or drop released material cost", () => {
  assert.equal(guardedChanges({ status: "closed" }, { status: "completed" }, 0), null);
  assert.deepEqual(guardedChanges({ status: "scheduled" }, { status: "completed", actual_cost: 0 }, 50), { status: "completed" });
  assert.throws(() => guardedChanges({ status: "completed" }, { status: "closed" }, 0), /Close Work Order/);
});
