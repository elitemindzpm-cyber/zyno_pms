import assert from "node:assert/strict";
import test from "node:test";
import { issueDay, issuePlace, matchUnit } from "../../server/lib/issue-place";

const units = [{ id: "u1", unit_ref: "NA71-21", unit_code: "NA71-21" }, { id: "u2", unit_ref: "NA71-22", unit_code: "NA71-22" }];
const db = {
  properties: { findFirst: async ({ where }: any) => (where.OR[0].title === "Al Ameen Residence 71" ? { id: "p1" } : null) },
  units: { findMany: async () => units },
};

test("the unit is found from the label the screen saves", () => {
  assert.equal(matchUnit(units, "NA71 - NA71-22")?.id, "u2");
  assert.equal(matchUnit(units, ""), undefined);
});

test("an issue is booked to its property and unit, and to Head Office only when there is none", async () => {
  assert.deepEqual(await issuePlace(db, "Al Ameen Residence 71", "NA71 - NA71-22"), { property_id: "p1", unit_id: "u2" });
  assert.deepEqual(await issuePlace(db, "", ""), { property_id: null, unit_id: null });
});

test("materials are booked on the work order date, never ahead of today", () => {
  assert.equal(issueDay(new Date("2026-10-15T00:00:00Z"), "2026-12-29"), "2026-10-15");
  assert.equal(issueDay("2027-01-10", "2026-12-29"), "2026-12-29");
  assert.equal(issueDay(null, "2026-12-29"), "2026-12-29");
});
