import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeCases } from "../../src/lib/case-list";
import { leaseDbKeys, sameLeaseRows } from "../../src/lib/lease-refs";
import { assertUnitsHaveNoRunningLease } from "../../server/services/leases";
import { UNIT_LEVEL_GLS } from "../../server/lib/finance-rpc";

const c = (leaseId: string, status = "planned") => ({ leaseId, status });

test("saving my check-out keeps a case another user added meanwhile", () => {
  const base = [c("A")];
  assert.deepEqual(mergeCases([c("A"), c("B")], base, [c("N"), c("A")]), [c("N"), c("A"), c("B")]);
});

test("my change wins on the case I edited, theirs on the one I did not touch", () => {
  const base = [c("A"), c("B")];
  assert.deepEqual(mergeCases([c("A"), c("B", "paid")], base, [c("A", "paid"), c("B")]), [c("A", "paid"), c("B", "paid")]);
});

test("a case removed by either side stays removed", () => {
  const base = [c("A"), c("B")];
  assert.deepEqual(mergeCases([c("A"), c("B")], base, [c("A")]), [c("A")]);
  assert.deepEqual(mergeCases([c("A")], base, [c("A"), c("B")]), [c("A")]);
});

const db = (unitStatus: string, running: any) => ({
  units: { findMany: async () => [{ id: "u1", unit_ref: "BO60-04", lease_status: unitStatus }] },
  leases: { findFirst: async (q: any) => { db.asked = q.where; return running; } },
}) as any;
db.asked = null as any;

test("a unit is not released while its lease still runs", async () => {
  await assert.rejects(assertUnitsHaveNoRunningLease({ id: "u1" }, db("Leased", { lease_number: "LS-2026-021" })), /LS-2026-021/);
  assert.equal(db.asked.actual_vacate_date, null);
});

test("a unit with no running lease, or already vacant, can be saved as vacant", async () => {
  await assertUnitsHaveNoRunningLease({ id: "u1" }, db("Leased", null));
  await assertUnitsHaveNoRunningLease({ id: "u1" }, db("VACANT", { lease_number: "X" }));
});

test("bank, cash and revenue are not kept per unit", () => {
  assert.deepEqual([...UNIT_LEVEL_GLS].sort(), ["12413", "12900", "21400", "21500"]);
  for (const gl of ["12000", "12100", "41100"]) assert.equal(UNIT_LEVEL_GLS.has(gl), false);
});

test("a lease on screen is found by its database id, then by its number", () => {
  const id = "0c60ebcd-ed7e-11f1-b14b-1a5bc3106dc0";
  assert.deepEqual(leaseDbKeys({ id: "LS-2026-021", reservationId: id }), [{ column: "id", value: id }, { column: "lease_number", value: "LS-2026-021" }]);
  assert.deepEqual(leaseDbKeys({ id: "LS-2026-021" }), [{ column: "lease_number", value: "LS-2026-021" }]);
  assert.deepEqual(leaseDbKeys({ id: "l434" }).map((k) => k.value), ["l434", "LS-L434"]);
});

test("two tenants with the same cheque number, amount and date are never updated together", () => {
  const rows = [{ id: 1834, lease_id: "LS-2026-317" }, { id: 1845, lease_id: "LS-2026-320" }];
  assert.deepEqual(sameLeaseRows(rows, ["LS-2026-317"]).map((r) => r.id), [1834]);
  assert.deepEqual(sameLeaseRows(rows, []), []);
  assert.deepEqual(sameLeaseRows([rows[0]], []).map((r) => r.id), [1834]);
});
