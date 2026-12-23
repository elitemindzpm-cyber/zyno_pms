import assert from "node:assert/strict";
import test from "node:test";
import { holdsUnit, leaseState, renewalStatus, type LeaseFacts } from "../../src/lib/lease-state";

const TODAY = "2026-12-23";
const lease = (p: Partial<LeaseFacts>): LeaseFacts => ({
  id: "a", ref: "LS-A", unit: "U-1", property: "P", tenant: "Tenant One", start: "2026-01-01", end: "2026-12-31", status: "ACTIVE", ...p,
});

test("a lease with no follow-on contract is never shown as renewed", () => {
  const l = lease({});
  const state = leaseState(l, [l], TODAY);
  assert.equal(state, "EXPIRING");
  assert.notEqual(renewalStatus(state, false), "renewal_confirmed");
});

test("two leases with the same dates get the same status", () => {
  const a = lease({ id: "a", unit: "BK-16", start: "2026-07-01" });
  const b = lease({ id: "b", unit: "BK-17", start: "2026-07-01", tenant: "Tenant Two" });
  assert.equal(leaseState(a, [a, b], TODAY), leaseState(b, [a, b], TODAY));
});

test("terminated, checked-out and vacated leases are closed, not expired or renewed", () => {
  for (const status of ["TERMINATED", "Closed", "checkout"]) assert.equal(leaseState(lease({ status }), [], TODAY), "CLOSED");
  assert.equal(leaseState(lease({ vacated: "2026-10-31" }), [], TODAY), "CLOSED");
  assert.equal(renewalStatus("CLOSED", true, "renewal_confirmed"), "closed");
});

test("an ended lease is expired until the unit goes to someone else", () => {
  const old = lease({ end: "2026-10-31" });
  assert.equal(leaseState(old, [old], TODAY), "EXPIRED");
  assert.equal(holdsUnit(old, [old], TODAY), true);
  const next = lease({ id: "b", tenant: "Tenant Two", start: "2027-01-01", end: "2027-12-31" });
  assert.equal(leaseState(old, [old, next], TODAY), "CLOSED");
});

test("a follow-on contract for the same tenant renews the lease", () => {
  const old = lease({ end: "2026-10-31" });
  const next = lease({ id: "b", tenant: "Mr. Tenant One", start: "2026-11-01", end: "2027-10-31" });
  assert.equal(leaseState(old, [old, next], TODAY), "RENEWED");
  assert.equal(holdsUnit(old, [old, next], TODAY), false);
});
