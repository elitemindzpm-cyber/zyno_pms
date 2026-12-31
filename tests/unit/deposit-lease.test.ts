import { test } from "node:test";
import assert from "node:assert/strict";
import { leaseOfDeposit } from "../../src/lib/deposit-lease";

const lease = (id: string, tenantName: string, status: string) => ({ id, reservationId: `uuid-${id}`, tenantName, unit: "OA25-13", property: "Al Ameen Residence 25", status });
const old = lease("LS-1", "M/s Old Tenant", "closed");
const next = lease("LS-2", "Mr. New Tenant", "active");

test("a new tenant's deposit is not tied to the previous occupant's closed lease", () => {
  assert.equal(leaseOfDeposit({ leaseId: "uuid-LS-2", unit: "OA25-13", tenant: "Mr. New Tenant" }, [old, next]), next);
  assert.equal(leaseOfDeposit({ unit: "OA25-13", tenant: "New Tenant" }, [old, next]), next);
  assert.equal(leaseOfDeposit({ unit: "OA25-13", tenant: "Someone Else" }, [old, next]), undefined);
  assert.equal(leaseOfDeposit({ unit: "OA25-13" }, [old, next]), undefined);
});

test("a deposit with a lease link that is not loaded matches no other lease", () => {
  assert.equal(leaseOfDeposit({ leaseId: "uuid-gone", unit: "OA25-13", tenant: "M/s Old Tenant" }, [old, next]), undefined);
});
