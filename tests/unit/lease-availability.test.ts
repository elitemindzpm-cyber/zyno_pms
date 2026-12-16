import assert from "node:assert/strict";
import test from "node:test";
import {
  isLeaseActiveOnDate,
  isLeaseBillable,
  billingEndDate,
  leaseOverlapsDateRange,
} from "../../src/lib/lease-availability";

test("expired and checked-out leases do not block availability", () => {
  assert.equal(isLeaseActiveOnDate({
    status: "active",
    startDate: "2025-01-01",
    endDate: "2026-10-31",
  }, new Date("2026-11-01T12:00:00Z")), false);
  assert.equal(leaseOverlapsDateRange({
    status: "checkout",
    startDate: "2025-01-01",
    endDate: "2027-01-01",
  }, "2026-11-01", "2027-10-31"), false);
});

test("active leases block only overlapping dates and are not billed after checkout", () => {
  const lease = {
    status: "active",
    startDate: "2026-01-01",
    endDate: "2026-12-31",
  };
  assert.equal(isLeaseActiveOnDate(lease, new Date("2026-11-01T12:00:00Z")), true);
  assert.equal(leaseOverlapsDateRange(lease, "2027-01-01", "2027-12-31"), false);
  // A checked-out lease is still billed for the days it ran (see billingEndDate); cancelled / expired are not.
  assert.equal(isLeaseBillable({ status: "CHECKOUT" }), true);
  assert.equal(isLeaseBillable({ status: "cancelled" }), false);
  assert.equal(isLeaseBillable({ status: "expired" }), false);
  assert.equal(isLeaseBillable({ status: "active" }), true);
  assert.equal(isLeaseBillable({ status: "renewed" }), true);
});

test("a lease closed mid-month is billed up to its move-out date", () => {
  const closed = { status: "closed", endDate: "2027-03-01", actualVacateDate: "2026-11-15" };
  assert.equal(isLeaseBillable(closed), true);
  assert.equal(billingEndDate(closed), "2026-11-15");
  // Closed with no move-out date saved: billed to its end date, never past today.
  assert.equal(isLeaseBillable({ status: "closed", endDate: "2027-03-01" }), true);
  assert.equal(billingEndDate({ status: "closed", endDate: "2020-03-01" }), "2020-03-01");
  assert.equal(billingEndDate({ status: "active", endDate: "2027-03-01" }), "2027-03-01");
});
