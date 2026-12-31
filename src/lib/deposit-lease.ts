/**
 * The lease a deposit belongs to. A unit passes from tenant to tenant, so the unit alone never identifies it:
 * the previous occupant's move-out must not show the new tenant's deposit as refunded.
 */
export interface DepositLink {
  leaseId?: string | null;
  tenant?: string | null;
  unit?: string | null;
  property?: string | null;
}

export interface DepositLease {
  id: string;
  reservationId?: string;
  tenantName: string;
  unit: string;
  property: string;
  status: string;
}

const key = (v: unknown) => String(v ?? "").toLowerCase().replace(/\b(mr|mrs|ms|miss|m\/s|messrs|dr)\b/g, "").replace(/[^a-z0-9]/g, "");

export function leaseOfDeposit<T extends DepositLease>(dep: DepositLink, leases: T[]): T | undefined {
  if (dep.leaseId) {
    const id = String(dep.leaseId);
    return leases.find((l) => String(l.reservationId || "") === id || String(l.id) === id);
  }
  // No lease link: tenant and unit must both agree. A lease still running wins over an earlier closed one.
  const tenant = key(dep.tenant);
  const unit = key(dep.unit);
  if (!tenant || !unit) return undefined;
  const own = leases.filter(
    (l) => key(l.tenantName) === tenant && key(l.unit) === unit && (!key(dep.property) || key(l.property) === key(dep.property)),
  );
  return own.find((l) => String(l.status).toLowerCase() !== "closed") ?? own[0];
}
