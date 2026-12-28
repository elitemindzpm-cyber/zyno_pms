import assert from "node:assert/strict";
import test from "node:test";
import { upcomingLease, type LeaseFacts } from "../../src/lib/lease-state";

const lease = (id: string, start: string, end: string, extra: Partial<LeaseFacts> = {}): LeaseFacts => ({
  id, unit: "205", property: "PQ50", tenant: id, start, end, status: "active", ...extra,
});
const today = "2026-12-28";

test("a unit vacated before the next lease starts is leased", () => {
  const old = lease("old", "2025-11-01", "2026-10-31", { status: "closed", vacated: "2026-10-31" });
  assert.equal(upcomingLease([old, lease("new", "2027-01-01", "2028-01-31")], today)?.id, "new");
});

test("a unit whose tenant is still in it is not leased ahead", () => {
  const renewed = lease("old", "2026-01-01", "2026-12-31", { status: "renewed", tenant: "a" });
  assert.equal(upcomingLease([renewed, lease("new", "2027-01-01", "2027-12-31", { tenant: "a" })], today), undefined);
  const expired = lease("old", "2025-01-01", "2026-11-30");
  assert.equal(upcomingLease([expired], today), undefined);
});

test("a closed or cancelled future lease leaves the unit vacant", () => {
  assert.equal(upcomingLease([lease("a", "2027-01-15", "2028-01-14", { status: "closed" })], today), undefined);
  assert.equal(upcomingLease([lease("b", "2027-01-15", "2028-01-14", { status: "cancelled" })], today), undefined);
});
